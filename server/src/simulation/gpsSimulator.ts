import { EventEmitter } from 'events';
import { decisionEngine, GPSUpdatePayload } from '../services/decisionEngine';
import { trafficPredictionService } from '../services/intelligence/trafficPredictionService';
import { LatLng, interpolateRoute, bearing, decodePolyline } from '../utils/geo';
import { GPSSource, VehicleType } from '../types/enums';
import { config } from '../config/env';
import { logger } from '../config/logger';

export interface SimulationOptions {
  vehicleId: string;
  vehicleType: VehicleType;
  routePolyline: string;              // Encoded Google polyline
  destination: string;
  destinationLat: number;
  destinationLng: number;
  speedKmh?: number;
  pingIntervalMs?: number;
  stepMeters?: number;
  loopRoute?: boolean;
}

export interface SimulationSession {
  id: string;
  vehicleId: string;
  status: 'running' | 'paused' | 'stopped';
  currentStep: number;
  totalSteps: number;
  speedKmh: number;
  startedAt: Date;
}

class GPSSimulator extends EventEmitter {
  private sessions = new Map<string, {
    options: SimulationOptions;
    points: LatLng[];
    currentStep: number;
    interval: ReturnType<typeof setInterval>;
    status: 'running' | 'paused' | 'stopped';
    startedAt: Date;
  }>();

  /**
   * Start a simulation session along a route polyline.
   * Pings the decision engine at every step exactly like a real GPS device.
   */
  start(sessionId: string, options: SimulationOptions): SimulationSession {
    if (!config.SIMULATION_ENABLED) {
      throw new Error('Simulation mode is disabled — set SIMULATION_ENABLED=true');
    }
    if (this.sessions.has(sessionId)) {
      throw new Error(`Session ${sessionId} already running`);
    }

    const speedKmh = options.speedKmh ?? config.SIMULATION_DEFAULT_SPEED_KMH;
    const stepMeters = options.stepMeters ?? 10;
    const routePoints = decodePolyline(options.routePolyline);
    const interpolated = interpolateRoute(routePoints, stepMeters);

    // Interval = (stepMeters / speed_m_s) * 1000ms
    const speedMs = speedKmh / 3.6;
    const pingIntervalMs = options.pingIntervalMs ?? Math.round((stepMeters / speedMs) * 1000);

    let currentStep = 0;

    const interval = setInterval(async () => {
      const session = this.sessions.get(sessionId);
      if (!session || session.status !== 'running') return;

      if (currentStep >= interpolated.length) {
        if (options.loopRoute) {
          currentStep = 0;
        } else {
          this.stop(sessionId);
          return;
        }
      }

      const pos = interpolated[currentStep];
      const prevPos = interpolated[Math.max(currentStep - 1, 0)];
      const vehicleBearing = bearing(prevPos, pos);

      const payload: GPSUpdatePayload = {
        vehicleId: options.vehicleId,
        lat: pos.lat,
        lng: pos.lng,
        speed: speedKmh,
        heading: vehicleBearing,
        timestamp: new Date(),
        vehicleType: options.vehicleType,
        destination: options.destination,
        destinationLat: options.destinationLat,
        destinationLng: options.destinationLng,
        confidence: 0.98,
        source: GPSSource.SIMULATION,
        isSimulated: true,
      };

      await decisionEngine.processGPSUpdate(payload).catch(err => {
        logger.warn(`Simulation GPS error at step ${currentStep}:`, err);
      });

      this.emit('step', { sessionId, step: currentStep, total: interpolated.length, pos });
      session.currentStep = currentStep;
      currentStep++;
    }, pingIntervalMs);

    this.sessions.set(sessionId, {
      options,
      points: interpolated,
      currentStep: 0,
      interval,
      status: 'running',
      startedAt: new Date(),
    });

    logger.info(
      `Simulation started: ${sessionId} (${interpolated.length} steps, ${speedKmh}km/h, ${pingIntervalMs}ms interval)`
    );

    return this.getSession(sessionId)!;
  }

  /** Pause a running simulation */
  pause(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.status = 'paused';
      logger.info(`Simulation paused: ${sessionId}`);
    }
  }

  /** Resume a paused simulation */
  resume(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session?.status === 'paused') {
      session.status = 'running';
      logger.info(`Simulation resumed: ${sessionId}`);
    }
  }

  /** Change speed during simulation */
  setSpeed(sessionId: string, speedKmh: number): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.options.speedKmh = speedKmh;
      logger.info(`Simulation speed changed: ${sessionId} → ${speedKmh}km/h`);
    }
  }

  /** Stop and clean up a simulation session */
  stop(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    clearInterval(session.interval);
    session.status = 'stopped';
    this.sessions.delete(sessionId);
    this.emit('stopped', { sessionId });
    logger.info(`Simulation stopped: ${sessionId}`);
  }

  /** Inject a simulated traffic jam at a junction */
  async injectCongestion(junctionId: string, lat: number, lng: number, level: 'heavy' | 'blocked'): Promise<void> {
    await trafficPredictionService.upsertTrafficSnapshot({
      junctionId,
      lat,
      lng,
      congestionLevel: level,
      congestionScore: level === 'blocked' ? 1.0 : 0.85,
      estimatedDelaySeconds: level === 'blocked' ? 999 : 120,
      averageSpeedKmh: level === 'blocked' ? 0 : 5,
      signalQueueLength: level === 'blocked' ? 20 : 10,
      source: 'manual',
      validForMs: 120_000,
    });
    logger.info(`Sim congestion injected at ${junctionId}: ${level}`);
    this.emit('congestion:injected', { junctionId, level });
  }

  /** Remove injected congestion */
  async clearCongestion(junctionId: string, lat: number, lng: number): Promise<void> {
    await trafficPredictionService.upsertTrafficSnapshot({
      junctionId,
      lat,
      lng,
      congestionLevel: 'free',
      congestionScore: 0,
      estimatedDelaySeconds: 0,
      averageSpeedKmh: 60,
      signalQueueLength: 0,
      source: 'manual',
      validForMs: 300_000,
    });
    logger.info(`Sim congestion cleared at ${junctionId}`);
  }

  getSession(sessionId: string): SimulationSession | undefined {
    const s = this.sessions.get(sessionId);
    if (!s) return undefined;
    return {
      id: sessionId,
      vehicleId: s.options.vehicleId,
      status: s.status,
      currentStep: s.currentStep,
      totalSteps: s.points.length,
      speedKmh: s.options.speedKmh ?? config.SIMULATION_DEFAULT_SPEED_KMH,
      startedAt: s.startedAt,
    };
  }

  getAllSessions(): SimulationSession[] {
    return Array.from(this.sessions.keys())
      .map(id => this.getSession(id))
      .filter(Boolean) as SimulationSession[];
  }
}

export const gpsSimulator = new GPSSimulator();
