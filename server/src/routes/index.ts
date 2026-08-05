import { Router } from 'express';
import { body, param } from 'express-validator';
import { validateRequest } from '../middleware/validate.middleware';
import { authenticate, isOperator, isAdmin, isAnalytics } from '../middleware/auth.middleware';

// Controllers
import { login, refresh, register, getMe } from '../controllers/auth.controller';
import { ingestGPSUpdate, getVehicleGPSHistory, getLiveVehiclePositions } from '../controllers/gps.controller';
import { getAllSignals, updateSignalState, manualOverrideSignal, bulkSyncSignals, getSignalHistory, releaseSignalOverride } from '../controllers/signal.controller';
import {
  activateCorridor, deactivateCorridor, getCorridorById,
  getActiveCorridors, approvePendingCorridor,
  getLiveRoute, recalculateRoute, getRouteHistory,
  approveReroute, rejectReroute, getPendingRerouteDecisions
} from '../controllers/corridor.controller';
import {
  uploadForDetection, startLiveFeed, submitLiveFrame,
  stopLiveFeed, getDetectionsForMedia, uploadMiddleware, receiveYoloResult
} from '../controllers/yolo.controller';
import {
  startSimulation, pauseSimulation, resumeSimulation, stopSimulation,
  setSimulationSpeed, getSimulationStatus, getAllSimulations,
  injectCongestion, clearCongestion
} from '../controllers/simulation.controller';
import { AuditLog } from '../models/OperationalModels';
import { Alert } from '../models/OperationalModels';
import { EmergencyVehicle } from '../models/EmergencyVehicle';
import { sendSuccess, asyncHandler } from '../middleware/errorHandler';

const router = Router();

// ── Auth ───────────────────────────────────────────────────────────────────
const authRouter = Router();
authRouter.post('/login',
  body('email').isEmail(),
  body('password').isLength({ min: 6 }),
  validateRequest,
  login
);
authRouter.post('/refresh', body('refreshToken').notEmpty(), validateRequest, refresh);
authRouter.post('/register', authenticate, isAdmin,
  body('name').notEmpty(),
  body('email').isEmail(),
  body('password').isLength({ min: 8 }),
  validateRequest,
  register
);
authRouter.get('/me', authenticate, getMe);

// ── GPS ────────────────────────────────────────────────────────────────────
const gpsRouter = Router();
gpsRouter.post('/update',
  authenticate,
  body('vehicleId').notEmpty(),
  body('lat').isFloat({ min: -90, max: 90 }),
  body('lng').isFloat({ min: -180, max: 180 }),
  body('confidence').isFloat({ min: 0, max: 1 }),
  validateRequest,
  ingestGPSUpdate
);
gpsRouter.get('/live', authenticate, isAnalytics, getLiveVehiclePositions);
gpsRouter.get('/vehicle/:vehicleId/history', authenticate, isAnalytics,
  param('vehicleId').notEmpty(),
  validateRequest,
  getVehicleGPSHistory
);

// ── Vehicles ───────────────────────────────────────────────────────────────
const vehiclesRouter = Router();
vehiclesRouter.get('/', authenticate, isAnalytics, asyncHandler(async (_req, res) => {
  const vehicles = await EmergencyVehicle.find().lean();
  sendSuccess(res, { vehicles, count: vehicles.length });
}));
vehiclesRouter.post('/', authenticate, isAdmin, asyncHandler(async (req, res) => {
  const vehicle = await EmergencyVehicle.create(req.body);
  sendSuccess(res, vehicle, 201);
}));
vehiclesRouter.get('/:id', authenticate, isAnalytics, asyncHandler(async (req, res) => {
  const vehicle = await EmergencyVehicle.findById(req.params.id)
    .populate('currentRouteId')
    .populate('activeCorridorId')
    .lean();
  if (!vehicle) throw new Error('Vehicle not found');
  sendSuccess(res, vehicle);
}));
vehiclesRouter.patch('/:id', authenticate, isOperator, asyncHandler(async (req, res) => {
  const vehicle = await EmergencyVehicle.findByIdAndUpdate(req.params.id, req.body, { new: true });
  sendSuccess(res, vehicle);
}));

// ── Signals ────────────────────────────────────────────────────────────────
const signalsRouter = Router();
signalsRouter.get('/', authenticate, isAnalytics, getAllSignals);
signalsRouter.post('/update', authenticate, isOperator, updateSignalState);
signalsRouter.post('/manual-override', authenticate, isOperator,
  body('signalId').notEmpty(),
  body('action').notEmpty(),
  body('reason').notEmpty().isLength({ min: 10 }),
  validateRequest,
  manualOverrideSignal
);
signalsRouter.post('/bulk-sync', authenticate, isAdmin, bulkSyncSignals);
signalsRouter.get('/:id/history', authenticate, isAnalytics, getSignalHistory);
signalsRouter.post('/:id/release-override', authenticate, isOperator, releaseSignalOverride);

// ── Corridors ──────────────────────────────────────────────────────────────
const corridorsRouter = Router();
corridorsRouter.get('/', authenticate, isAnalytics, getActiveCorridors);
corridorsRouter.post('/activate', authenticate, isOperator,
  body('vehicleId').notEmpty(),
  body('routeId').notEmpty(),
  validateRequest,
  activateCorridor
);
corridorsRouter.post('/:id/deactivate', authenticate, isOperator, deactivateCorridor);
corridorsRouter.get('/:id', authenticate, isAnalytics, getCorridorById);
corridorsRouter.post('/:id/approve', authenticate, isOperator, approvePendingCorridor);

// ── Routes ─────────────────────────────────────────────────────────────────
const routesRouter = Router();
routesRouter.get('/live/:vehicleId', authenticate, isAnalytics, getLiveRoute);
routesRouter.post('/recalculate', authenticate, isOperator,
  body('vehicleId').notEmpty(),
  body('destinationLat').isFloat(),
  body('destinationLng').isFloat(),
  body('destinationName').notEmpty(),
  validateRequest,
  recalculateRoute
);
routesRouter.get('/:id/history', authenticate, isAnalytics, getRouteHistory);

// ── Reroute decisions ──────────────────────────────────────────────────────
const rerouteRouter = Router();
rerouteRouter.get('/pending', authenticate, isOperator, getPendingRerouteDecisions);
rerouteRouter.post('/:decisionId/approve', authenticate, isOperator, approveReroute);
rerouteRouter.post('/:decisionId/reject', authenticate, isOperator, rejectReroute);

// ── YOLO ───────────────────────────────────────────────────────────────────
const yoloRouter = Router();
yoloRouter.post('/result', receiveYoloResult);
yoloRouter.post('/upload', authenticate, isOperator, uploadMiddleware.single('file'), uploadForDetection);
yoloRouter.post('/live/start', authenticate, isOperator, startLiveFeed);
yoloRouter.post('/live/frame', authenticate, isOperator, uploadMiddleware.single('frame'), submitLiveFrame);
yoloRouter.post('/live/stop', authenticate, isOperator, stopLiveFeed);
yoloRouter.get('/detections/:mediaId', authenticate, isAnalytics, getDetectionsForMedia);

// ── Simulation ─────────────────────────────────────────────────────────────
const simRouter = Router();
simRouter.get('/', authenticate, getAllSimulations);
simRouter.post('/start', authenticate, isOperator, startSimulation);
simRouter.post('/:sessionId/pause', authenticate, isOperator, pauseSimulation);
simRouter.post('/:sessionId/resume', authenticate, isOperator, resumeSimulation);
simRouter.post('/:sessionId/stop', authenticate, isOperator, stopSimulation);
simRouter.patch('/:sessionId/speed', authenticate, isOperator, setSimulationSpeed);
simRouter.get('/:sessionId', authenticate, getSimulationStatus);
simRouter.post('/congestion/inject', authenticate, isOperator, injectCongestion);
simRouter.post('/congestion/clear', authenticate, isOperator, clearCongestion);

// ── Audit ──────────────────────────────────────────────────────────────────
const auditRouter = Router();
auditRouter.get('/', authenticate, isAdmin, asyncHandler(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit as string ?? '100', 10), 500);
  const page = parseInt(req.query.page as string ?? '1', 10);
  const { action, entityType, actorId } = req.query;
  const filter: Record<string, unknown> = {};
  if (action) filter.action = { $regex: action, $options: 'i' };
  if (entityType) filter.entityType = entityType;
  if (actorId) filter.actorId = actorId;

  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).limit(limit).skip((page - 1) * limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  sendSuccess(res, { logs, total, page, limit });
}));

// ── Alerts ─────────────────────────────────────────────────────────────────
const alertsRouter = Router();
alertsRouter.get('/', authenticate, isAnalytics, asyncHandler(async (req, res) => {
  const { acknowledged, severity } = req.query;
  const filter: Record<string, unknown> = {};
  if (acknowledged !== undefined) filter.isAcknowledged = acknowledged === 'true';
  if (severity) filter.severity = severity;
  const alerts = await Alert.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  sendSuccess(res, { alerts, count: alerts.length });
}));
alertsRouter.post('/:id/acknowledge', authenticate, isOperator, asyncHandler(async (req, res) => {
  await Alert.findByIdAndUpdate(req.params.id, {
    isAcknowledged: true,
    acknowledgedByOperatorId: req.user!.sub,
    acknowledgedAt: new Date(),
  });
  sendSuccess(res, { acknowledged: true });
}));

// ── Health ─────────────────────────────────────────────────────────────────
const healthRouter = Router();
healthRouter.get('/', asyncHandler(async (_req, res) => {
  sendSuccess(res, { status: 'healthy', timestamp: new Date(), version: '1.0.0' });
}));

// ── Mount all routers ──────────────────────────────────────────────────────
router.use('/auth', authRouter);
router.use('/gps', gpsRouter);
router.use('/vehicles', vehiclesRouter);
router.use('/signals', signalsRouter);
router.use('/corridors', corridorsRouter);
router.use('/routes', routesRouter);
router.use('/reroute', rerouteRouter);
router.use('/yolo', yoloRouter);
router.use('/simulation', simRouter);
router.use('/audit-logs', auditRouter);
router.use('/alerts', alertsRouter);
router.use('/health', healthRouter);

export default router;
