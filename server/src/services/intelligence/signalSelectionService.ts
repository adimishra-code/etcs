import mongoose from 'mongoose';
import { Signal, ISignal } from '../../models/Signal';
import { SignalState } from '../../types/enums';
import { LatLng, haversineDistance, etaSeconds } from '../../utils/geo';
import { config } from '../../config/env';
import { redis, REDIS_KEYS, REDIS_TTL } from '../../config/redis';
import { logger } from '../../config/logger';
import { ICorridorSignalPlan } from '../../models/CorridorSession';
import { auditService } from '../auditService';

export interface SignalControlCommand {
  signalId: string;
  junctionId: string;
  targetState: SignalState;
  durationSeconds: number;
  reason: string;
  corridorSessionId?: string;
}

class SignalSelectionService {
  /**
   * Build the ordered signal activation plan for a corridor session.
   * Selects the next N signals along the route and computes when each
   * should turn green based on the vehicle's current speed and ETA.
   */
  async buildSignalPlan(
    vehiclePosition: LatLng,
    vehicleSpeedKmh: number,
    junctionIds: string[],
    _corridorSessionId: string,
    lookahead: number = config.CORRIDOR_LOOKAHEAD_SIGNALS
  ): Promise<ICorridorSignalPlan[]> {
    // Fetch signal documents for junctions in the route
    const signals = await Signal.find({
      junctionId: { $in: junctionIds },
      isOnline: true,
    }).lean();

    const signalMap = new Map<string, (typeof signals)[0]>(
      signals.map(s => [s.junctionId, s])
    );

    const plan: ICorridorSignalPlan[] = [];
    const now = new Date();
    const PRE_GREEN_OFFSET_MS = config.CORRIDOR_PRE_GREEN_SECONDS * 1000;

    let idx = 0;
    for (const junctionId of junctionIds.slice(0, lookahead)) {
      const signal = signalMap.get(junctionId);
      if (!signal) continue;

      const distMeters = haversineDistance(vehiclePosition, { lat: signal.lat, lng: signal.lng });
      const etaSec = etaSeconds(distMeters, vehicleSpeedKmh);

      // Activate green PRE_GREEN_SECONDS before vehicle arrives
      const plannedGreenAt = new Date(now.getTime() + etaSec * 1000 - PRE_GREEN_OFFSET_MS);

      plan.push({
        signalId: signal._id as mongoose.Types.ObjectId,
        junctionId,
        plannedGreenAt,
        durationSeconds: signal.emergencyGreenDurationSeconds,
        sequenceIndex: idx,
        distanceFromVehicleMeters: distMeters,
        status: 'pending',
      });

      idx++;
    }

    return plan;
  }

  /**
   * Apply an emergency green command to a signal.
   * Saves to DB, updates Redis hot state, writes audit log.
   */
  async applyEmergencyGreen(
    signalId: string,
    corridorSessionId: string,
    durationSeconds: number,
    actorType: 'system' | 'user' = 'system'
  ): Promise<void> {
    const signal = await Signal.findById(signalId);
    if (!signal) {
      logger.warn(`Signal ${signalId} not found for emergency green`);
      return;
    }

    const before = { currentState: signal.currentState };
    const expiresAt = new Date(Date.now() + durationSeconds * 1000);

    await Signal.findByIdAndUpdate(signalId, {
      currentState: SignalState.EMERGENCY_GREEN,
      stateChangedAt: new Date(),
      stateExpiresAt: expiresAt,
      controlledByCorridorId: new mongoose.Types.ObjectId(corridorSessionId),
    });

    // Hot state
    await this.cacheSignalState(signalId, SignalState.EMERGENCY_GREEN, expiresAt);

    await auditService.logSignalChange(
      signalId,
      before,
      { currentState: SignalState.EMERGENCY_GREEN, corridorSessionId },
      'signal.selection.service',
      actorType === 'system' ? undefined : corridorSessionId
    );

    logger.info(`Signal ${signal.junctionId} set to EMERGENCY_GREEN for ${durationSeconds}s`);
  }

  /**
   * Restore a signal to its normal auto-cycle after corridor passage.
   */
  async restoreNormalCycle(signalId: string, corridorSessionId: string): Promise<void> {
    const signal = await Signal.findById(signalId);
    if (!signal) return;

    const before = { currentState: signal.currentState };

    await Signal.findByIdAndUpdate(signalId, {
      currentState: SignalState.RED,
      stateChangedAt: new Date(),
      stateExpiresAt: undefined,
      controlledByCorridorId: undefined,
    });

    await this.cacheSignalState(signalId, SignalState.RED, undefined);

    await auditService.logSignalChange(
      signalId,
      before,
      { currentState: SignalState.RED, restoredByCorridor: corridorSessionId },
      'signal.selection.service'
    );
  }

  /**
   * Apply a manual override to a signal with automatic revert scheduling.
   */
  async applyManualOverride(
    signalId: string,
    targetState: SignalState,
    durationSeconds: number | null,
    operatorId: string
  ): Promise<ISignal> {
    const signal = await Signal.findById(signalId);
    if (!signal) throw new Error(`Signal ${signalId} not found`);

    const before = { currentState: signal.currentState };
    const expiresAt = durationSeconds ? new Date(Date.now() + durationSeconds * 1000) : undefined;

    const updated = await Signal.findByIdAndUpdate(
      signalId,
      {
        currentState: targetState === SignalState.EMERGENCY_GREEN ? SignalState.MANUAL_OVERRIDE : targetState,
        stateChangedAt: new Date(),
        stateExpiresAt: expiresAt,
        isUnderManualOverride: true,
        overrideOperatorId: new mongoose.Types.ObjectId(operatorId),
        controlledByCorridorId: undefined,
      },
      { new: true }
    );

    await this.cacheSignalState(signalId, SignalState.MANUAL_OVERRIDE, expiresAt);

    await auditService.logSignalChange(
      signalId,
      before,
      { currentState: targetState, operatorId, durationSeconds },
      'signal.selection.service',
      operatorId
    );

    return updated!;
  }

  /**
   * Release manual override and return control to the system.
   */
  async releaseManualOverride(signalId: string, operatorId: string): Promise<void> {
    const signal = await Signal.findById(signalId);
    if (!signal) return;

    const before = { currentState: signal.currentState, isUnderManualOverride: true };

    await Signal.findByIdAndUpdate(signalId, {
      currentState: SignalState.RED,
      isUnderManualOverride: false,
      overrideOperatorId: undefined,
      stateExpiresAt: undefined,
    });

    await this.cacheSignalState(signalId, SignalState.RED, undefined);
    await auditService.logSignalChange(signalId, before, { isUnderManualOverride: false }, 'signal.selection.service', operatorId);
  }

  /** Get all signals currently under a corridor's control */
  async getSignalsControlledByCorridor(corridorSessionId: string): Promise<ISignal[]> {
    return Signal.find({
      controlledByCorridorId: new mongoose.Types.ObjectId(corridorSessionId),
    });
  }

  private async cacheSignalState(
    signalId: string,
    state: SignalState,
    expiresAt?: Date
  ): Promise<void> {
    const payload = { state, expiresAt: expiresAt?.toISOString() };
    await redis.setex(
      REDIS_KEYS.signalState(signalId),
      REDIS_TTL.signalState,
      JSON.stringify(payload)
    );
  }

  /** Sweep expired signal states (called by heartbeat job) */
  async restoreExpiredSignals(): Promise<number> {
    const now = new Date();
    const expired = await Signal.find({
      stateExpiresAt: { $lt: now },
      currentState: { $in: [SignalState.EMERGENCY_GREEN, SignalState.MANUAL_OVERRIDE] },
    });

    for (const signal of expired) {
      await this.restoreNormalCycle(signal._id.toString(), 'expired');
      logger.info(`Auto-restored expired signal ${signal.junctionId}`);
    }

    return expired.length;
  }
}

export const signalSelectionService = new SignalSelectionService();
