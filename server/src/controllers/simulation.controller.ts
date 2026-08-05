import { Request, Response } from 'express';
import { gpsSimulator } from '../simulation/gpsSimulator';
import { AppError, sendSuccess, asyncHandler } from '../middleware/errorHandler';
import { config } from '../config/env';
import { VehicleType } from '../types/enums';
import { v4 as uuidv4 } from 'uuid';

const guardSimulation = (): void => {
  if (!config.SIMULATION_ENABLED) {
    throw new AppError('Simulation mode is disabled', 403, 'SIMULATION_DISABLED');
  }
};

export const startSimulation = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();

  const {
    vehicleId, vehicleType, routePolyline,
    destination, destinationLat, destinationLng,
    speedKmh, pingIntervalMs, loopRoute = false,
  } = req.body as {
    vehicleId: string;
    vehicleType: VehicleType;
    routePolyline: string;
    destination: string;
    destinationLat: number;
    destinationLng: number;
    speedKmh?: number;
    pingIntervalMs?: number;
    loopRoute?: boolean;
  };

  const sessionId = uuidv4();

  const session = gpsSimulator.start(sessionId, {
    vehicleId,
    vehicleType,
    routePolyline,
    destination,
    destinationLat,
    destinationLng,
    speedKmh,
    pingIntervalMs,
    loopRoute,
  });

  sendSuccess(res, session, 201);
});

export const pauseSimulation = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();
  const { sessionId } = req.params;
  gpsSimulator.pause(sessionId);
  sendSuccess(res, { sessionId, status: 'paused' });
});

export const resumeSimulation = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();
  const { sessionId } = req.params;
  gpsSimulator.resume(sessionId);
  sendSuccess(res, { sessionId, status: 'running' });
});

export const stopSimulation = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();
  const { sessionId } = req.params;
  gpsSimulator.stop(sessionId);
  sendSuccess(res, { sessionId, status: 'stopped' });
});

export const setSimulationSpeed = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();
  const { sessionId } = req.params;
  const { speedKmh } = req.body as { speedKmh: number };
  gpsSimulator.setSpeed(sessionId, speedKmh);
  sendSuccess(res, { sessionId, speedKmh });
});

export const getSimulationStatus = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();
  const { sessionId } = req.params;
  const session = gpsSimulator.getSession(sessionId);
  if (!session) throw new AppError('Simulation session not found', 404);
  sendSuccess(res, session);
});

export const getAllSimulations = asyncHandler(async (_req: Request, res: Response) => {
  guardSimulation();
  const sessions = gpsSimulator.getAllSessions();
  sendSuccess(res, { sessions, count: sessions.length });
});

export const injectCongestion = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();
  const { junctionId, lat, lng, level } = req.body as {
    junctionId: string;
    lat: number;
    lng: number;
    level: 'heavy' | 'blocked';
  };
  await gpsSimulator.injectCongestion(junctionId, lat, lng, level);
  sendSuccess(res, { junctionId, level, injected: true });
});

export const clearCongestion = asyncHandler(async (req: Request, res: Response) => {
  guardSimulation();
  const { junctionId, lat, lng } = req.body as {
    junctionId: string;
    lat: number;
    lng: number;
  };
  await gpsSimulator.clearCongestion(junctionId, lat, lng);
  sendSuccess(res, { junctionId, cleared: true });
});
