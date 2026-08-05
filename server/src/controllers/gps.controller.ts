import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { GPSLog } from '../models/GPSLog';
import { EmergencyVehicle } from '../models/EmergencyVehicle';
import { decisionEngine, GPSUpdatePayload } from '../services/decisionEngine';
import { AppError, sendSuccess, asyncHandler } from '../middleware/errorHandler';
import { config } from '../config/env';
import { GPSSource } from '../types/enums';
import { logger } from '../config/logger';

/**
 * POST /api/gps/update
 * Primary GPS ingestion endpoint. Accepts updates from real vehicles and simulation.
 */
export const ingestGPSUpdate = asyncHandler(
  async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
    const {
      vehicleId,
      lat,
      lng,
      speed = 0,
      heading = 0,
      timestamp,
      vehicleType,
      destination,
      destinationLat,
      destinationLng,
      confidence = 1.0,
      source = GPSSource.DEVICE,
      routeId,
      isSimulated = false,
    } = req.body as {
      vehicleId: string;
      lat: number;
      lng: number;
      speed?: number;
      heading?: number;
      timestamp?: string;
      vehicleType?: string;
      destination?: string;
      destinationLat?: number;
      destinationLng?: number;
      confidence?: number;
      source?: string;
      routeId?: string;
      isSimulated?: boolean;
    };

    // Validate vehicle exists
    const vehicle = await EmergencyVehicle.findById(vehicleId).lean();
    if (!vehicle) {
      throw new AppError(`Vehicle ${vehicleId} not found`, 404, 'VEHICLE_NOT_FOUND');
    }

    // Block real updates during simulation-only mode (if configured)
    if (!isSimulated && source === GPSSource.SIMULATION && !config.SIMULATION_ENABLED) {
      throw new AppError('Simulation mode is disabled', 403, 'SIMULATION_DISABLED');
    }

    const deviceTimestamp = timestamp ? new Date(timestamp) : new Date();
    const freshnessMs = Date.now() - deviceTimestamp.getTime();

    // Persist GPS log
    const gpsLog = await GPSLog.create({
      vehicleId: new mongoose.Types.ObjectId(vehicleId),
      vehicleType: vehicleType ?? vehicle.vehicleType,
      lat,
      lng,
      speed,
      heading,
      destination,
      destinationLat,
      destinationLng,
      routeId: routeId ? new mongoose.Types.ObjectId(routeId) : undefined,
      confidence,
      freshness: freshnessMs,
      routeDeviationScore: 0,       // Will be computed by decision engine
      source: source as GPSSource,
      isSimulated,
      deviceTimestamp,
      serverTimestamp: new Date(),
    });

    // Feed into decision engine (non-blocking — do not await if we want max throughput)
    const enginePayload: GPSUpdatePayload = {
      vehicleId,
      lat,
      lng,
      speed,
      heading,
      timestamp: deviceTimestamp,
      vehicleType: vehicleType as GPSUpdatePayload['vehicleType'],
      destination,
      destinationLat,
      destinationLng,
      confidence,
      source,
      routeId,
      isSimulated,
    };

    // Run engine asynchronously — respond immediately so vehicle clients aren't blocked
    decisionEngine.processGPSUpdate(enginePayload).catch(err => {
      logger.error('Decision engine error on GPS update:', err);
    });

    sendSuccess(
      res,
      { logId: gpsLog._id, received: true, freshnessMs },
      202
    );
  }
);

/**
 * GET /api/gps/vehicle/:vehicleId/history
 * Returns paginated GPS history for a vehicle.
 */
export const getVehicleGPSHistory = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { vehicleId } = req.params;
    const limit = Math.min(parseInt(req.query.limit as string ?? '100', 10), 500);
    const before = req.query.before ? new Date(req.query.before as string) : new Date();

    const logs = await GPSLog.find({
      vehicleId: new mongoose.Types.ObjectId(vehicleId),
      serverTimestamp: { $lt: before },
    })
      .sort({ serverTimestamp: -1 })
      .limit(limit)
      .lean();

    sendSuccess(res, { vehicleId, logs, count: logs.length });
  }
);

/**
 * GET /api/gps/live
 * Returns live positions of all active vehicles from Redis cache.
 */
export const getLiveVehiclePositions = asyncHandler(
  async (_req: Request, res: Response): Promise<void> => {
    const vehicles = await EmergencyVehicle.find({
      gpsIsFresh: true,
      status: { $in: ['dispatched', 'en_route', 'on_scene'] },
    })
      .select('callSign vehicleType livePosition currentSpeed heading gpsConfidence lastGpsAt priority status')
      .lean();

    sendSuccess(res, { vehicles, count: vehicles.length, fetchedAt: new Date() });
  }
);
