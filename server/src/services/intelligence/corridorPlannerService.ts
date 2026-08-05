import mongoose from 'mongoose';
import { CorridorSession, ICorridorSession } from '../../models/CorridorSession';
import { EmergencyVehicle } from '../../models/EmergencyVehicle';
import { Route } from '../../models/Route';
import { CorridorStatus, VehicleType, VEHICLE_PRIORITY } from '../../types/enums';
import { signalSelectionService } from './signalSelectionService';
import { etaService } from './etaService';
import { conflictService, ConflictMatch } from './conflictService';
import { LatLng, decodePolyline, haversineDistance } from '../../utils/geo';
import { redis, REDIS_KEYS, REDIS_TTL } from '../../config/redis';
import { config } from '../../config/env';
import { logger } from '../../config/logger';
import { auditService } from '../auditService';

export interface CorridorActivationResult {
  session: ICorridorSession;
  conflictsResolved: boolean;
  requiresOperatorApproval: boolean;
  conflictingSessionIds: string[];
  conflictSummary: ConflictMatch[];
}

class CorridorPlannerService {
  /**
   * Activate a new green corridor for a vehicle.
   * Checks for conflicting corridors, resolves by priority, builds signal plan.
   */
  async activateCorridor(
    vehicleId: string,
    routeId: string,
    isSimulated = false,
    operatorId?: string
  ): Promise<CorridorActivationResult> {
    const vehicle = await EmergencyVehicle.findById(vehicleId);
    if (!vehicle) throw new Error(`Vehicle ${vehicleId} not found`);

    const route = await Route.findById(routeId);
    if (!route) throw new Error(`Route ${routeId} not found`);

    if (!vehicle.livePosition) throw new Error('Vehicle has no live GPS position');

    const routePoints = route.encodedPolyline ? decodePolyline(route.encodedPolyline) : [];
    const analysis = await conflictService.analyse({
      routeJunctionIds: route.junctionIds,
      routePoints,
      vehicleType: vehicle.vehicleType,
      priority: vehicle.priority,
    });

    // Pause any lower-priority corridors so the new corridor can safely take over.
    for (const match of analysis.matches.filter(m => m.recommendedAction === 'pause_existing')) {
      await this.pauseCorridorSession(
        match.sessionId,
        `Paused for higher-priority ${vehicle.vehicleType} corridor (${vehicleId})`,
        operatorId
      );
      logger.info(`Paused conflicting corridor ${match.sessionId} for ${vehicle.vehicleType}`);
    }

    const conflictingIds = analysis.conflictingSessionIds.map(id => new mongoose.Types.ObjectId(id));
    const requiresOperatorApproval = analysis.requiresOperatorApproval;
    const conflictsResolved = analysis.matches.length === 0 || !requiresOperatorApproval;

    // ── Build signal plan ────────────────────────────────────────────────────
    const position: LatLng = {
      lat: vehicle.livePosition.lat,
      lng: vehicle.livePosition.lng,
    };

    const newSession = await CorridorSession.create({
      vehicleId: new mongoose.Types.ObjectId(vehicleId),
      vehicleType: vehicle.vehicleType,
      routeId: new mongoose.Types.ObjectId(routeId),
      priority: vehicle.priority,
      status: requiresOperatorApproval ? CorridorStatus.PENDING : CorridorStatus.ACTIVE,
      activatedAt: requiresOperatorApproval ? undefined : new Date(),
      signalPlan: [],
      currentSignalIndex: 0,
      lookaheadCount: config.CORRIDOR_LOOKAHEAD_SIGNALS,
      etaSeconds: route.etaSeconds,
      etaUpdatedAt: new Date(),
      originLat: position.lat,
      originLng: position.lng,
      destinationLat: route.destinationLat,
      destinationLng: route.destinationLng,
      destinationName: route.destinationName,
      conflictingSessionIds: conflictingIds,
      operatorApprovalRequired: requiresOperatorApproval,
      isSimulated,
    });

    const signalPlan = await signalSelectionService.buildSignalPlan(
      position,
      vehicle.currentSpeed || config.SIMULATION_DEFAULT_SPEED_KMH,
      route.junctionIds,
      newSession._id.toString()
    );

    newSession.signalPlan = signalPlan;
    await newSession.save();

    // Update vehicle reference
    await EmergencyVehicle.findByIdAndUpdate(vehicleId, {
      activeCorridorId: newSession._id,
    });

    // Cache in Redis
    await redis.setex(
      REDIS_KEYS.corridorSession(newSession._id.toString()),
      REDIS_TTL.corridorSession,
      JSON.stringify({ id: newSession._id, status: newSession.status, vehicleId })
    );

    // Add to active corridors set
    if (newSession.status === CorridorStatus.ACTIVE) {
      await redis.sadd(REDIS_KEYS.activeCorridors(), newSession._id.toString());
    }

    await auditService.logCorridorActivation(
      newSession._id.toString(),
      vehicleId,
      operatorId
    );

    // Immediately activate the first N signals if approved
    if (!requiresOperatorApproval) {
      await this.activateNextSignals(newSession._id.toString());
    }

    if (analysis.matches.length > 0) {
      await auditService.log({
        actorType: operatorId ? 'user' : 'system',
        actorId: operatorId,
        action: 'corridor.conflict_detected',
        entityType: 'CorridorSession',
        entityId: newSession._id.toString(),
        sourceModule: 'corridor.service',
        metadata: {
          vehicleId,
          conflictCount: analysis.matches.length,
          conflictsResolved,
          requiresOperatorApproval,
          conflictingSessionIds: analysis.conflictingSessionIds,
        },
        severity: requiresOperatorApproval ? 'high' : 'medium',
      });
    }

    return {
      session: newSession,
      conflictsResolved,
      requiresOperatorApproval,
      conflictingSessionIds: analysis.conflictingSessionIds,
      conflictSummary: analysis.matches,
    };
  }

  /**
   * Evaluate whether a corridor preview would require operator approval.
   * This mirrors the activation-time conflict logic without mutating state.
   */
  async previewCorridorRequirements(input: {
    vehicleType: VehicleType;
    routeJunctionIds: string[];
    routePoints?: LatLng[];
  }): Promise<{
    signalPlanCount: number;
    requiresOperatorApproval: boolean;
    conflictingSessionIds: string[];
    conflictCount: number;
  }> {
    const analysis = await conflictService.analyse({
      routeJunctionIds: input.routeJunctionIds,
      routePoints: input.routePoints,
      vehicleType: input.vehicleType,
      priority: VEHICLE_PRIORITY[input.vehicleType]
    });

    return {
      signalPlanCount: Math.max(1, Math.min(input.routeJunctionIds.length, config.CORRIDOR_LOOKAHEAD_SIGNALS)),
      requiresOperatorApproval: analysis.requiresOperatorApproval,
      conflictingSessionIds: analysis.conflictingSessionIds,
      conflictCount: analysis.conflictingSessionIds.length,
    };
  }

  /**
   * Activate the next pending signals in the corridor plan.
   * Called on each GPS update to keep the corridor rolling.
   */
  async activateNextSignals(corridorSessionId: string): Promise<void> {
    const session = await CorridorSession.findById(corridorSessionId);
    if (!session || session.status !== CorridorStatus.ACTIVE) return;

    const now = new Date();

    for (let i = session.currentSignalIndex; i < session.signalPlan.length; i++) {
      const entry = session.signalPlan[i];

      if (entry.status === 'pending' && entry.plannedGreenAt <= now) {
        await signalSelectionService.applyEmergencyGreen(
          entry.signalId.toString(),
          corridorSessionId,
          entry.durationSeconds
        );

        session.signalPlan[i].status = 'active';
        session.signalPlan[i].actualGreenAt = now;
        session.markModified('signalPlan');
      }

      // Mark signals the vehicle has passed as completed
      if (
        entry.status === 'active' &&
        entry.distanceFromVehicleMeters < 30
      ) {
        session.signalPlan[i].status = 'completed';
        session.currentSignalIndex = i + 1;
        session.markModified('signalPlan');
        await signalSelectionService.restoreNormalCycle(
          entry.signalId.toString(),
          corridorSessionId
        );
      }
    }

    await session.save();
  }

  /**
   * Advance the corridor after a GPS update — recompute ETAs and activate upcoming signals.
   */
  async advanceCorridor(
    corridorSessionId: string,
    vehiclePosition: LatLng,
    vehicleSpeedKmh: number
  ): Promise<void> {
    const session = await CorridorSession.findById(corridorSessionId);
    if (!session || session.status !== CorridorStatus.ACTIVE) return;

    const destination: LatLng = {
      lat: session.destinationLat,
      lng: session.destinationLng,
    };

    const etaResult = await etaService.compute(vehiclePosition, destination, vehicleSpeedKmh);

    // Update distance travelled
    const distTravelled = haversineDistance(
      { lat: session.originLat, lng: session.originLng },
      vehiclePosition
    );

    await CorridorSession.findByIdAndUpdate(corridorSessionId, {
      etaSeconds: etaResult.etaSeconds,
      etaUpdatedAt: new Date(),
      distanceTravelledMeters: distTravelled,
    });

    await this.activateNextSignals(corridorSessionId);

    // Check if vehicle has arrived
    const distToDestination = haversineDistance(vehiclePosition, destination);
    if (distToDestination < 50) {
      await this.deactivateCorridor(corridorSessionId, 'arrived');
    }
  }

  /**
   * Deactivate a corridor session and restore all controlled signals.
   */
  async deactivateCorridor(
    corridorSessionId: string,
    reason: string,
    operatorId?: string
  ): Promise<void> {
    const session = await CorridorSession.findById(corridorSessionId);
    if (!session) return;

    // Restore all signals still under this corridor
    const controlledSignals = await signalSelectionService.getSignalsControlledByCorridor(
      corridorSessionId
    );
    for (const signal of controlledSignals) {
      await signalSelectionService.restoreNormalCycle(
        signal._id.toString(),
        corridorSessionId
      );
    }

    // Mark all pending plan entries as skipped
    for (let i = 0; i < session.signalPlan.length; i++) {
      if (session.signalPlan[i].status === 'pending') {
        session.signalPlan[i].status = 'skipped';
      }
    }
    session.status = CorridorStatus.COMPLETED;
    session.deactivatedAt = new Date();
    session.deactivationReason = reason;
    session.markModified('signalPlan');
    await session.save();

    // Update vehicle
    await EmergencyVehicle.findByIdAndUpdate(session.vehicleId, {
      activeCorridorId: undefined,
    });

    // Remove from Redis active set
    await redis.srem(REDIS_KEYS.activeCorridors(), corridorSessionId);

    // Resume any paused sessions (lower-priority corridors that were suspended)
    const paused = await CorridorSession.find({
      status: CorridorStatus.PAUSED,
      conflictingSessionIds: new mongoose.Types.ObjectId(corridorSessionId),
    });
    for (const ps of paused) {
      await CorridorSession.findByIdAndUpdate(ps._id, {
        status: CorridorStatus.ACTIVE,
        activatedAt: new Date(),
        deactivationReason: undefined,
      });
      await EmergencyVehicle.findByIdAndUpdate(ps.vehicleId, {
        activeCorridorId: ps._id,
      });
      await redis.sadd(REDIS_KEYS.activeCorridors(), ps._id.toString());
      await this.activateNextSignals(ps._id.toString());
      logger.info(`Resumed paused corridor ${ps._id} after higher-priority completed`);
    }

    await auditService.logCorridorDeactivation(corridorSessionId, reason, operatorId);
  }

  /**
   * Rebuild the signal plan when a reroute occurs mid-session.
   */
  async rebuildCorridorPlan(
    corridorSessionId: string,
    newRouteId: string,
    vehiclePosition: LatLng,
    vehicleSpeedKmh: number
  ): Promise<void> {
    const session = await CorridorSession.findById(corridorSessionId);
    if (!session) return;

    const route = await Route.findById(newRouteId);
    if (!route) return;

    // Restore all signals still under the old plan
    const controlled = await signalSelectionService.getSignalsControlledByCorridor(corridorSessionId);
    for (const signal of controlled) {
      await signalSelectionService.restoreNormalCycle(signal._id.toString(), corridorSessionId);
    }

    // Build fresh plan for new route
    const newPlan = await signalSelectionService.buildSignalPlan(
      vehiclePosition,
      vehicleSpeedKmh,
      route.junctionIds,
      corridorSessionId
    );

    await CorridorSession.findByIdAndUpdate(corridorSessionId, {
      routeId: new mongoose.Types.ObjectId(newRouteId),
      signalPlan: newPlan,
      currentSignalIndex: 0,
    });

    await this.activateNextSignals(corridorSessionId);
  }

  private async pauseCorridorSession(
    corridorSessionId: string,
    reason: string,
    operatorId?: string
  ): Promise<void> {
    const session = await CorridorSession.findById(corridorSessionId);
    if (!session) return;

    const controlledSignals = await signalSelectionService.getSignalsControlledByCorridor(corridorSessionId);
    for (const signal of controlledSignals) {
      await signalSelectionService.restoreNormalCycle(signal._id.toString(), corridorSessionId);
    }

    for (let i = 0; i < session.signalPlan.length; i++) {
      if (session.signalPlan[i].status !== 'completed') {
        session.signalPlan[i].status = 'pending';
        session.signalPlan[i].actualGreenAt = undefined;
      }
    }
    session.status = CorridorStatus.PAUSED;
    session.deactivatedAt = new Date();
    session.deactivationReason = reason;
    session.markModified('signalPlan');
    await session.save();

    await EmergencyVehicle.findByIdAndUpdate(session.vehicleId, {
      activeCorridorId: undefined,
    });

    await redis.srem(REDIS_KEYS.activeCorridors(), corridorSessionId);
    await auditService.log({
      actorType: operatorId ? 'user' : 'system',
      actorId: operatorId,
      action: 'corridor.pause',
      entityType: 'CorridorSession',
      entityId: corridorSessionId,
      sourceModule: 'corridor.service',
      metadata: { reason },
      severity: 'high',
    });
  }
}

export const corridorPlannerService = new CorridorPlannerService();
