import mongoose from 'mongoose';
import { Signal } from '../models/Signal';
import { ManualOverride, AuditLog } from '../models/OperationalModels';
import { signalSelectionService } from '../services/intelligence/signalSelectionService';
import { CorridorSession } from '../models/CorridorSession';
import { CorridorStatus, OverrideAction, SignalState } from '../types/enums';
import { AppError, sendSuccess, asyncHandler } from '../middleware/errorHandler';
import { emitSignalUpdate } from '../sockets/socket.server';
import { auditService } from '../services/auditService';

/**
 * GET /api/signals
 */
export const getAllSignals = asyncHandler(async (req, res) => {
  const { junctionId, state, isOnline } = req.query;
  const filter: Record<string, unknown> = {};
  if (junctionId) filter.junctionId = junctionId;
  if (state) filter.currentState = state;
  if (isOnline !== undefined) filter.isOnline = isOnline === 'true';

  const signals = await Signal.find(filter)
    .select('junctionId name lat lng currentState stateChangedAt isUnderManualOverride isOnline controlledByCorridorId')
    .lean();

  sendSuccess(res, { signals, count: signals.length });
});

/**
 * POST /api/signals/update
 */
export const updateSignalState = asyncHandler(async (req, res) => {
  const { signalId, state, reason, corridorSessionId } = req.body as {
    signalId: string;
    state: SignalState;
    reason: string;
    corridorSessionId?: string;
  };

  const signal = await Signal.findById(signalId);
  if (!signal) throw new AppError('Signal not found', 404);
  if (signal.isUnderManualOverride) {
    throw new AppError('Signal is under manual override — release first', 409);
  }

  const before = { currentState: signal.currentState };
  await Signal.findByIdAndUpdate(signalId, {
    currentState: state,
    stateChangedAt: new Date(),
    controlledByCorridorId: corridorSessionId
      ? new mongoose.Types.ObjectId(corridorSessionId)
      : undefined,
  });

  await auditService.logSignalChange(signalId, before, { currentState: state, reason }, 'signal.controller', req.user?.sub);
  emitSignalUpdate({ signalId, junctionId: signal.junctionId, state, reason, updatedAt: new Date() });

  sendSuccess(res, { signalId, newState: state });
});

/**
 * POST /api/signals/manual-override
 */
export const manualOverrideSignal = asyncHandler(async (req, res) => {
  const {
    signalId, action, reason,
    durationSeconds = null,
    corridorSessionId,
  } = req.body as {
    signalId: string;
    action: OverrideAction;
    reason: string;
    durationSeconds?: number | null;
    corridorSessionId?: string;
  };

  const operatorId = req.user!.sub;
  const signal = await Signal.findById(signalId);
  if (!signal) throw new AppError('Signal not found', 404);

  const previousState = {
    currentState: signal.currentState,
    isUnderManualOverride: signal.isUnderManualOverride,
  };

  // If corridor is active on this signal, pause it
  if (signal.controlledByCorridorId) {
    const session = await CorridorSession.findById(signal.controlledByCorridorId);
    if (session && session.status === CorridorStatus.ACTIVE) {
      await CorridorSession.findByIdAndUpdate(session._id, { status: CorridorStatus.PAUSED });
    }
  }

  let targetState: SignalState;
  switch (action) {
    case OverrideAction.FORCE_GREEN: targetState = SignalState.MANUAL_OVERRIDE; break;
    case OverrideAction.FORCE_RED:   targetState = SignalState.RED; break;
    case OverrideAction.FORCE_AMBER: targetState = SignalState.AMBER; break;
    case OverrideAction.SUSPEND_AUTO: targetState = signal.currentState; break;
    default: throw new AppError(`Unknown override action: ${action}`, 400);
  }

  const updatedSignal = await signalSelectionService.applyManualOverride(
    signalId, targetState, durationSeconds, operatorId
  );

  const override = await ManualOverride.create({
    operatorId: new mongoose.Types.ObjectId(operatorId),
    operatorRole: req.user!.role,
    signalId: new mongoose.Types.ObjectId(signalId),
    corridorSessionId: corridorSessionId ? new mongoose.Types.ObjectId(corridorSessionId) : undefined,
    action,
    reason,
    previousState,
    startedAt: new Date(),
    scheduledRevertAt: durationSeconds ? new Date(Date.now() + durationSeconds * 1000) : undefined,
    isActive: true,
  });

  await auditService.logManualOverride(
    operatorId, req.user!.role, action, 'Signal', signalId, reason, previousState
  );

  emitSignalUpdate({
    signalId,
    junctionId: updatedSignal.junctionId,
    state: updatedSignal.currentState,
    overrideId: override._id,
    operatorId,
    reason,
  });

  sendSuccess(res, { overrideId: override._id, signal: updatedSignal });
});

/**
 * POST /api/signals/bulk-sync
 */
export const bulkSyncSignals = asyncHandler(async (req, res) => {
  const { signals } = req.body as {
    signals: Array<{ junctionId: string; lat: number; lng: number; name: string }>;
  };

  const ops = signals.map(s => ({
    updateOne: {
      filter: { junctionId: s.junctionId },
      update: { $setOnInsert: { junctionId: s.junctionId, lat: s.lat, lng: s.lng, name: s.name } },
      upsert: true,
    },
  }));

  const result = await Signal.bulkWrite(ops);
  sendSuccess(res, { upserted: result.upsertedCount, modified: result.modifiedCount });
});

/**
 * GET /api/signals/:id/history
 */
export const getSignalHistory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const limit = Math.min(parseInt(req.query.limit as string ?? '50', 10), 200);

  const history = await AuditLog.find({
    entityType: 'Signal',
    entityId: id,
    action: { $in: ['signal.state_change', 'manual_override.force_green', 'manual_override.force_red'] },
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  sendSuccess(res, { signalId: id, history, count: history.length });
});

/**
 * POST /api/signals/:id/release-override
 */
export const releaseSignalOverride = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const operatorId = req.user!.sub;

  await signalSelectionService.releaseManualOverride(id, operatorId);
  await ManualOverride.updateMany(
    { signalId: new mongoose.Types.ObjectId(id), isActive: true },
    { isActive: false, revertedAt: new Date(), revertedByOperatorId: new mongoose.Types.ObjectId(operatorId) }
  );

  const signal = await Signal.findById(id).lean();
  emitSignalUpdate({ signalId: id, state: SignalState.RED, overrideReleased: true });

  sendSuccess(res, { signalId: id, released: true, currentState: signal?.currentState });
});
