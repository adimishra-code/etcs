import { Request, Response } from 'express';
import { emergencyService, CreateEmergencyDTO, UpdateDestinationDTO, PreviewEmergencyDTO } from '../services/emergencyService';
import { EmergencyVehicle } from '../models/EmergencyVehicle';
import { AppError, sendSuccess, asyncHandler } from '../middleware/errorHandler';
import { VehicleType } from '../types/enums';
import { logger } from '../config/logger';

/**
 * POST /api/emergency/preview
 *
 * Generates a read-only route preview for the operator portal.
 */
export const previewEmergency = asyncHandler(async (req: Request, res: Response) => {
  const {
    vehicleType,
    startLocation,
    destination,
  } = req.body as {
    vehicleType: VehicleType;
    startLocation: { lat?: number; lng?: number; address?: string };
    destination: { lat?: number; lng?: number; address?: string };
  };

  if (!Object.values(VehicleType).includes(vehicleType)) {
    throw new AppError(
      `Invalid vehicleType. Must be one of: ${Object.values(VehicleType).join(', ')}`,
      400,
      'INVALID_VEHICLE_TYPE'
    );
  }

  try {
    const result = await emergencyService.previewEmergency({
      vehicleType,
      startLocation,
      destination,
    } satisfies PreviewEmergencyDTO);

    sendSuccess(res, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Preview generation failed';
    if (message.includes('no route') || message.includes('No route') || message.includes('Google Maps returned no route')) {
      throw new AppError(message, 502, 'ROUTE_UNAVAILABLE');
    }
    if (message.includes('Geocoding')) {
      throw new AppError(message, 502, 'GEOCODING_FAILED');
    }
    throw new AppError(message, 500, 'PREVIEW_FAILED');
  }
});

/**
 * POST /api/emergency/create
 *
 * Creates a fully operational emergency: vehicle, route, corridor, decision engine trigger.
 * Accepts lat/lng or address string for both start and destination.
 */
export const createEmergency = asyncHandler(async (req: Request, res: Response) => {
  const {
    vehicleType,
    callSign,
    startLocation,
    destination,
    notes,
    isSimulated = false,
  } = req.body as {
    vehicleType: VehicleType;
    callSign?: string;
    startLocation: { lat?: number; lng?: number; address?: string };
    destination: { lat?: number; lng?: number; address?: string };
    notes?: string;
    isSimulated?: boolean;
  };

  // ── Validate vehicleType ─────────────────────────────────────────────────
  if (!Object.values(VehicleType).includes(vehicleType)) {
    throw new AppError(
      `Invalid vehicleType. Must be one of: ${Object.values(VehicleType).join(', ')}`,
      400,
      'INVALID_VEHICLE_TYPE'
    );
  }

  // ── Validate startLocation ───────────────────────────────────────────────
  const hasStartCoords =
    startLocation?.lat !== undefined && startLocation?.lng !== undefined;
  const hasStartAddress = !!startLocation?.address?.trim();

  if (!hasStartCoords && !hasStartAddress) {
    throw new AppError(
      'startLocation must provide either { lat, lng } or { address }',
      400,
      'INVALID_START_LOCATION'
    );
  }

  if (
    hasStartCoords &&
    (startLocation.lat! < -90 || startLocation.lat! > 90 ||
      startLocation.lng! < -180 || startLocation.lng! > 180)
  ) {
    throw new AppError('startLocation coordinates are out of valid range', 400, 'INVALID_COORDS');
  }

  // ── Validate destination ─────────────────────────────────────────────────
  const hasDestCoords =
    destination?.lat !== undefined && destination?.lng !== undefined;
  const hasDestAddress = !!destination?.address?.trim();

  if (!hasDestCoords && !hasDestAddress) {
    throw new AppError(
      'destination must provide either { lat, lng } or { address }',
      400,
      'INVALID_DESTINATION'
    );
  }

  if (
    hasDestCoords &&
    (destination.lat! < -90 || destination.lat! > 90 ||
      destination.lng! < -180 || destination.lng! > 180)
  ) {
    throw new AppError('destination coordinates are out of valid range', 400, 'INVALID_COORDS');
  }

  const dto: CreateEmergencyDTO = {
    vehicleType,
    callSign,
    startLocation,
    destination,
    operatorId: req.user!.sub,
    operatorRole: req.user!.role,
    notes,
    isSimulated,
  };

  let result;
  try {
    result = await emergencyService.createEmergency(dto);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Emergency creation failed';

    // Map known error patterns to appropriate HTTP codes
    if (message.includes('Duplicate emergency')) {
      throw new AppError(message, 409, 'DUPLICATE_EMERGENCY');
    }
    if (message.includes('no route') || message.includes('No route') || message.includes('Google Maps returned no route')) {
      throw new AppError(message, 502, 'ROUTE_UNAVAILABLE');
    }
    if (message.includes('Geocoding')) {
      throw new AppError(message, 502, 'GEOCODING_FAILED');
    }

    logger.error('Emergency creation error:', err);
    throw new AppError(message, 500, 'EMERGENCY_CREATION_FAILED');
  }

  sendSuccess(
    res,
    {
      vehicle: {
        id: result.vehicle._id,
        callSign: result.vehicle.callSign,
        vehicleType: result.vehicle.vehicleType,
        status: result.vehicle.status,
        priority: result.priority,
        livePosition: result.vehicle.livePosition,
        destination: result.vehicle.destination,
        destinationLat: result.vehicle.destinationLat,
        destinationLng: result.vehicle.destinationLng,
      },
      route: {
        id: result.route._id,
        encodedPolyline: result.route.encodedPolyline,
        distanceMeters: result.distanceMeters,
        etaSeconds: result.etaSeconds,
        junctionCount: result.junctionCount,
        junctionIds: result.route.junctionIds,
        congestionScore: result.route.congestionScore,
        warnings: result.route.warnings,
      },
      corridorSession: {
        id: result.corridorSession._id,
        status: result.corridorSession.status,
        signalPlanCount: result.corridorSession.signalPlan.length,
        requiresOperatorApproval: result.corridorSession.operatorApprovalRequired,
        activatedAt: result.corridorSession.activatedAt,
      },
      eta: {
        seconds: result.etaSeconds,
        minutes: Math.round(result.etaSeconds / 60),
        formatted: formatETA(result.etaSeconds),
      },
      priority: result.priority,
    },
    201
  );
});

/**
 * POST /api/emergency/cancel
 */
export const cancelEmergency = asyncHandler(async (req: Request, res: Response) => {
  const { vehicleId, reason } = req.body as {
    vehicleId: string;
    reason?: string;
  };

  if (!vehicleId) throw new AppError('vehicleId is required', 400, 'MISSING_VEHICLE_ID');

  try {
    await emergencyService.cancelEmergency(
      vehicleId,
      req.user!.sub,
      reason ?? 'operator_cancelled'
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cancellation failed';
    if (message.includes('not found')) throw new AppError(message, 404, 'VEHICLE_NOT_FOUND');
    if (message.includes('not active')) throw new AppError(message, 400, 'NOT_ACTIVE');
    throw new AppError(message, 500, 'CANCEL_FAILED');
  }

  sendSuccess(res, {
    vehicleId,
    cancelled: true,
    reason: reason ?? 'operator_cancelled',
    cancelledBy: req.user!.sub,
    cancelledAt: new Date(),
  });
});

/**
 * POST /api/emergency/update-destination
 */
export const updateDestination = asyncHandler(async (req: Request, res: Response) => {
  const { vehicleId, newDestination } = req.body as {
    vehicleId: string;
    newDestination: { lat?: number; lng?: number; address?: string };
  };

  if (!vehicleId) throw new AppError('vehicleId is required', 400, 'MISSING_VEHICLE_ID');

  const hasCoords = newDestination?.lat !== undefined && newDestination?.lng !== undefined;
  const hasAddress = !!newDestination?.address?.trim();

  if (!hasCoords && !hasAddress) {
    throw new AppError(
      'newDestination must provide either { lat, lng } or { address }',
      400,
      'INVALID_DESTINATION'
    );
  }

  const dto: UpdateDestinationDTO = {
    vehicleId,
    newDestination,
    operatorId: req.user!.sub,
  };

  let result;
  try {
    result = await emergencyService.updateDestination(dto);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Destination update failed';
    if (message.includes('not found')) throw new AppError(message, 404, 'VEHICLE_NOT_FOUND');
    if (message.includes('No route found')) throw new AppError(message, 502, 'ROUTE_UNAVAILABLE');
    throw new AppError(message, 500, 'UPDATE_FAILED');
  }

  sendSuccess(res, {
    vehicleId,
    route: {
      id: result.route._id,
      encodedPolyline: result.route.encodedPolyline,
      distanceMeters: result.route.totalDistanceMeters,
      etaSeconds: result.etaSeconds,
      junctionCount: result.route.junctionIds.length,
    },
    eta: {
      seconds: result.etaSeconds,
      minutes: Math.round(result.etaSeconds / 60),
      formatted: formatETA(result.etaSeconds),
    },
    destinationUpdated: true,
  });
});

/**
 * GET /api/emergency/active
 * Returns all currently active emergencies with vehicle + corridor data.
 */
export const getActiveEmergencies = asyncHandler(async (_req: Request, res: Response) => {
  const vehicles = await EmergencyVehicle.find({
    status: { $in: ['dispatched', 'en_route', 'on_scene'] },
  })
    .populate('currentRouteId', 'encodedPolyline etaSeconds totalDistanceMeters junctionIds congestionScore')
    .populate('activeCorridorId', 'status signalPlan etaSeconds activatedAt')
    .sort({ priority: 1, createdAt: -1 })
    .lean();

  const emergencies = vehicles.map(v => ({
    vehicleId: v._id,
    callSign: v.callSign,
    vehicleType: v.vehicleType,
    priority: v.priority,
    status: v.status,
    livePosition: v.livePosition,
    destination: v.destination,
    gpsIsFresh: v.gpsIsFresh,
    gpsConfidence: v.gpsConfidence,
    lastGpsAt: v.lastGpsAt,
    currentSpeed: v.currentSpeed,
    heading: v.heading,
    rerouteCount: v.rerouteCount,
    route: v.currentRouteId,
    corridor: v.activeCorridorId,
  }));

  sendSuccess(res, { emergencies, count: emergencies.length });
});

/**
 * GET /api/emergency/:vehicleId
 */
export const getEmergencyById = asyncHandler(async (req: Request, res: Response) => {
  const vehicle = await EmergencyVehicle.findById(req.params.vehicleId)
    .populate('currentRouteId')
    .populate('activeCorridorId')
    .populate('assignedOperator', 'name email role')
    .lean();

  if (!vehicle) throw new AppError('Emergency vehicle not found', 404, 'NOT_FOUND');

  sendSuccess(res, vehicle);
});

// ── Helper ────────────────────────────────────────────────────────────────────

function formatETA(seconds: number): string {
  if (seconds <= 0) return '< 1 min';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}min` : `${hrs}h`;
}
