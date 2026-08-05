import mongoose from 'mongoose';
import { CorridorSession } from '../models/CorridorSession';
import { Route } from '../models/Route';
import { EmergencyVehicle } from '../models/EmergencyVehicle';
import { RerouteDecision } from '../models/TrafficModels';
import { corridorPlannerService } from '../services/intelligence/corridorPlannerService';
import { reroutePolicyService } from '../services/intelligence/reroutePolicyService';
import { decisionEngine } from '../services/decisionEngine';
import { CorridorStatus, RouteStatus } from '../types/enums';
import { AppError, sendSuccess, asyncHandler } from '../middleware/errorHandler';
import { emitCorridorDeactivated } from '../sockets/socket.server';

// ── Corridors ──────────────────────────────────────────────────────────────

export const activateCorridor = asyncHandler(async (req, res) => {
  const { vehicleId, routeId, isSimulated = false } = req.body as {
    vehicleId: string;
    routeId: string;
    isSimulated?: boolean;
  };

  const result = await corridorPlannerService.activateCorridor(
    vehicleId, routeId, isSimulated, req.user?.sub
  );

  sendSuccess(res, {
    sessionId: result.session._id,
    status: result.session.status,
    requiresOperatorApproval: result.requiresOperatorApproval,
    conflictsResolved: result.conflictsResolved,
    conflictCount: result.conflictingSessionIds.length,
    signalPlanCount: result.session.signalPlan.length,
  }, 201);
});

export const deactivateCorridor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason = 'operator_cancelled' } = req.body as { reason?: string };

  const session = await CorridorSession.findById(id);
  if (!session) throw new AppError('Corridor session not found', 404);

  await corridorPlannerService.deactivateCorridor(id, reason, req.user?.sub);
  emitCorridorDeactivated({ sessionId: id, reason, deactivatedBy: req.user?.sub });

  sendSuccess(res, { sessionId: id, deactivated: true, reason });
});

export const getCorridorById = asyncHandler(async (req, res) => {
  const session = await CorridorSession.findById(req.params.id)
    .populate('vehicleId', 'callSign vehicleType livePosition')
    .populate('routeId', 'encodedPolyline destinationName etaSeconds')
    .lean();

  if (!session) throw new AppError('Corridor session not found', 404);
  sendSuccess(res, session);
});

export const getActiveCorridors = asyncHandler(async (_req, res) => {
  const sessions = await CorridorSession.find({
    status: { $in: [CorridorStatus.ACTIVE, CorridorStatus.PENDING, CorridorStatus.PAUSED] },
  })
    .populate('vehicleId', 'callSign vehicleType priority')
    .sort({ priority: 1, createdAt: -1 })
    .lean();

  sendSuccess(res, { sessions, count: sessions.length });
});

export const approvePendingCorridor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const session = await CorridorSession.findById(id);
  if (!session) throw new AppError('Session not found', 404);
  if (session.status !== CorridorStatus.PENDING) {
    throw new AppError('Session is not in pending state', 400);
  }

  await CorridorSession.findByIdAndUpdate(id, {
    status: CorridorStatus.ACTIVE,
    activatedAt: new Date(),
    approvedByOperatorId: new mongoose.Types.ObjectId(req.user!.sub),
    approvedAt: new Date(),
  });

  await corridorPlannerService.activateNextSignals(id);
  sendSuccess(res, { sessionId: id, status: CorridorStatus.ACTIVE });
});

// ── Routes ─────────────────────────────────────────────────────────────────

export const getLiveRoute = asyncHandler(async (req, res) => {
  const { vehicleId } = req.params;
  const vehicle = await EmergencyVehicle.findById(vehicleId)
    .populate('currentRouteId')
    .lean();

  if (!vehicle) throw new AppError('Vehicle not found', 404);

  sendSuccess(res, {
    vehicle: {
      id: vehicle._id,
      callSign: vehicle.callSign,
      status: vehicle.status,
      livePosition: vehicle.livePosition,
    },
    route: vehicle.currentRouteId,
    corridorId: vehicle.activeCorridorId,
  });
});

export const recalculateRoute = asyncHandler(async (req, res) => {
  const { vehicleId, destinationLat, destinationLng, destinationName, isSimulated = false } = req.body as {
    vehicleId: string;
    destinationLat: number;
    destinationLng: number;
    destinationName: string;
    isSimulated?: boolean;
  };

  const vehicle = await EmergencyVehicle.findById(vehicleId).lean();
  if (!vehicle?.livePosition) throw new AppError('Vehicle has no live position', 400);

  const newRoute = await decisionEngine.computeAndSaveRoute(
    vehicleId,
    { lat: vehicle.livePosition.lat, lng: vehicle.livePosition.lng },
    { lat: destinationLat, lng: destinationLng },
    destinationName,
    isSimulated
  );

  if (!newRoute) throw new AppError('Failed to compute route', 502, 'ROUTE_COMPUTATION_FAILED');

  // Cancel old route
  if (vehicle.currentRouteId) {
    await Route.findByIdAndUpdate(vehicle.currentRouteId, { status: RouteStatus.CANCELLED });
  }

  await EmergencyVehicle.findByIdAndUpdate(vehicleId, {
    currentRouteId: newRoute._id,
    destination: destinationName,
    destinationLat,
    destinationLng,
    routeStatus: RouteStatus.ACTIVE,
  });

  sendSuccess(res, {
    routeId: newRoute._id,
    etaSeconds: newRoute.etaSeconds,
    distanceMeters: newRoute.totalDistanceMeters,
    congestionScore: newRoute.congestionScore,
    junctionCount: newRoute.junctionIds.length,
  });
});

export const getRouteHistory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const routes = await Route.find({ vehicleId: new mongoose.Types.ObjectId(id) })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  sendSuccess(res, { routes, count: routes.length });
});

export const approveReroute = asyncHandler(async (req, res) => {
  const { decisionId } = req.params;
  await reroutePolicyService.operatorApprove(decisionId, req.user!.sub);
  sendSuccess(res, { decisionId, status: 'approved' });
});

export const rejectReroute = asyncHandler(async (req, res) => {
  const { decisionId } = req.params;
  await reroutePolicyService.operatorReject(decisionId, req.user!.sub);
  sendSuccess(res, { decisionId, status: 'rejected' });
});

export const getPendingRerouteDecisions = asyncHandler(async (_req, res) => {
  const decisions = await RerouteDecision.find({ status: 'pending' })
    .populate('vehicleId', 'callSign vehicleType')
    .sort({ createdAt: -1 })
    .lean();
  sendSuccess(res, { decisions, count: decisions.length });
});
