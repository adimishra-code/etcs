import { Server as HTTPServer } from 'http';
import { Server, Socket } from 'socket.io';
import { corsOrigins, config, isDev } from '../config/env';
import { authenticateSocket } from '../middleware/auth.middleware';
import { decisionEngine } from '../services/decisionEngine';
import { logger } from '../config/logger';

export const SOCKET_ROOMS = {
  DASHBOARD: 'dashboard',
  SIGNALS: 'signals',
  VEHICLES: 'vehicles',
  ROUTES: 'routes',
  ALERTS: 'alerts',
  OPERATORS: 'operators',
  vehicle: (id: string) => `vehicle:${id}`,
  corridor: (id: string) => `corridor:${id}`,
} as const;

export const SOCKET_EVENTS = {
  // Outbound (server → client)
  VEHICLE_UPDATE: 'vehicle:update',
  VEHICLE_REROUTE: 'vehicle:reroute',
  ROUTE_PREDICTION: 'route:prediction',
  SIGNAL_UPDATE: 'signal:update',
  CORRIDOR_ACTIVATE: 'corridor:activate',
  CORRIDOR_DEACTIVATE: 'corridor:deactivate',
  ALERT_NEW: 'alert:new',
  TRAFFIC_SNAPSHOT: 'traffic:snapshot',
  YOLO_DETECTION: 'yolo:detection',
  CONFLICT_DETECTED: 'conflict:detected',
  CONFLICT_RESOLVED: 'conflict:resolved',
  OVERRIDE_REQUESTED: 'override:requested',
  OVERRIDE_APPROVED: 'override:approved',
  OVERRIDE_REJECTED: 'override:rejected',
  SYSTEM_HEALTH: 'system:health',
  GPS_STALE: 'health:gps_stale',

  // Inbound (client → server)
  SUBSCRIBE_VEHICLE: 'subscribe:vehicle',
  UNSUBSCRIBE_VEHICLE: 'unsubscribe:vehicle',
  SUBSCRIBE_CITY: 'subscribe:city',
  OPERATOR_OVERRIDE_SIGNAL: 'operator:override_signal',
  OPERATOR_APPROVE_REROUTE: 'operator:approve_reroute',
  OPERATOR_REJECT_REROUTE: 'operator:reject_reroute',
  SIM_START: 'sim:start',
  SIM_STOP: 'sim:stop',
  SIM_INJECT_CONGESTION: 'sim:inject_congestion',
  SIM_INJECT_ROADBLOCK: 'sim:inject_roadblock',
} as const;

let io: Server;

export function initializeSocket(server: HTTPServer): Server {
  io = new Server(server, {
    cors: {
      origin: corsOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 30000,
    pingInterval: 25000,
  });

  // ── Auth middleware ──────────────────────────────────────────────────────
  io.use((socket, next) => {
    const token =
      socket.handshake.auth.token ||
      socket.handshake.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      // Allow anonymous for simulation mode in dev
      if (isDev && config.SIMULATION_ENABLED) {
        (socket as Socket & { user?: unknown }).user = { role: 'operator', sub: 'dev' };
        return next();
      }
      return next(new Error('Authentication required'));
    }

    try {
      const user = authenticateSocket(token);
      (socket as Socket & { user?: unknown }).user = user;
      next();
    } catch {
      next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    logger.debug(`Socket connected: ${socket.id}`);

    // Auto-join dashboard room
    socket.join(SOCKET_ROOMS.DASHBOARD);

    // ── Room subscriptions ───────────────────────────────────────────────
    socket.on(SOCKET_EVENTS.SUBSCRIBE_VEHICLE, (vehicleId: string) => {
      socket.join(SOCKET_ROOMS.vehicle(vehicleId));
      socket.join(SOCKET_ROOMS.VEHICLES);
      logger.debug(`Socket ${socket.id} subscribed to vehicle ${vehicleId}`);
    });

    socket.on(SOCKET_EVENTS.UNSUBSCRIBE_VEHICLE, (vehicleId: string) => {
      socket.leave(SOCKET_ROOMS.vehicle(vehicleId));
    });

    socket.on(SOCKET_EVENTS.SUBSCRIBE_CITY, () => {
      socket.join(SOCKET_ROOMS.VEHICLES);
      socket.join(SOCKET_ROOMS.SIGNALS);
      socket.join(SOCKET_ROOMS.ALERTS);
      socket.join(SOCKET_ROOMS.ROUTES);
      logger.debug(`Socket ${socket.id} subscribed to all city events`);
    });

    // ── Operator: approve reroute ────────────────────────────────────────
    socket.on(
      SOCKET_EVENTS.OPERATOR_APPROVE_REROUTE,
      async (data: { decisionId: string }) => {
        const user = (socket as Socket & { user?: { sub: string } }).user;
        if (!user) return;
        logger.info(`Operator ${user.sub} approved reroute ${data.decisionId}`);
        io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.OVERRIDE_APPROVED, {
          decisionId: data.decisionId,
          approvedBy: user.sub,
        });
      }
    );

    // ── Operator: reject reroute ─────────────────────────────────────────
    socket.on(
      SOCKET_EVENTS.OPERATOR_REJECT_REROUTE,
      async (data: { decisionId: string }) => {
        const user = (socket as Socket & { user?: { sub: string } }).user;
        if (!user) return;
        io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.OVERRIDE_REJECTED, {
          decisionId: data.decisionId,
          rejectedBy: user.sub,
        });
      }
    );

    socket.on('disconnect', reason => {
      logger.debug(`Socket disconnected: ${socket.id} — ${reason}`);
    });

    socket.on('error', err => {
      logger.error(`Socket error ${socket.id}:`, err);
    });
  });

  // ── Bridge decision engine events → Socket.IO ────────────────────────────
  decisionEngine.on('vehicle:update', data => {
    // Attach server timestamp so clients can reject out-of-order updates
    const withTs = { ...data, timestamp: Date.now() };
    io.to(SOCKET_ROOMS.VEHICLES).emit(SOCKET_EVENTS.VEHICLE_UPDATE, withTs);
    io.to(SOCKET_ROOMS.vehicle(data.vehicleId)).emit(SOCKET_EVENTS.VEHICLE_UPDATE, withTs);
  });

  decisionEngine.on('vehicle:reroute', data => {
    io.to(SOCKET_ROOMS.VEHICLES).emit(SOCKET_EVENTS.VEHICLE_REROUTE, data);
    io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.VEHICLE_REROUTE, data);
  });

  decisionEngine.on('route:prediction', data => {
    io.to(SOCKET_ROOMS.ROUTES).emit(SOCKET_EVENTS.ROUTE_PREDICTION, data);
    io.to(SOCKET_ROOMS.vehicle(data.vehicleId)).emit(SOCKET_EVENTS.ROUTE_PREDICTION, data);
  });

  decisionEngine.on('corridor:activated', data => {
    io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CORRIDOR_ACTIVATE, data);
  });

  decisionEngine.on('alert:new', data => {
    io.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.ALERT_NEW, data);
    io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.ALERT_NEW, data);
  });

  decisionEngine.on('conflict:detected', data => {
    io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CONFLICT_DETECTED, data);
    io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.CONFLICT_DETECTED, data);
    io.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.CONFLICT_DETECTED, data);
  });

  decisionEngine.on('conflict:resolved', data => {
    io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CONFLICT_RESOLVED, data);
    io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.CONFLICT_RESOLVED, data);
    io.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.CONFLICT_RESOLVED, data);
  });

  decisionEngine.on('override:requested', data => {
    io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.OVERRIDE_REQUESTED, data);
  });

  decisionEngine.on('health:gps_stale', data => {
    io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.GPS_STALE, data);
    io.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.GPS_STALE, data);
  });

  logger.info('Socket.IO server initialized');
  return io;
}

export function getSocketServer(): Server {
  if (!io) throw new Error('Socket.IO server not initialized');
  return io;
}

/** Broadcast a signal state change to all subscribers */
export function emitSignalUpdate(signalData: Record<string, unknown>): void {
  if (!io) return;
  io.to(SOCKET_ROOMS.SIGNALS).emit(SOCKET_EVENTS.SIGNAL_UPDATE, signalData);
}

/** Broadcast a corridor deactivation */
export function emitCorridorDeactivated(data: Record<string, unknown>): void {
  if (!io) return;
  io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CORRIDOR_DEACTIVATE, data);
}

/** Broadcast a traffic snapshot update */
export function emitTrafficSnapshot(data: Record<string, unknown>): void {
  if (!io) return;
  io.to(SOCKET_ROOMS.SIGNALS).emit(SOCKET_EVENTS.TRAFFIC_SNAPSHOT, data);
}

// Server-side YOLO dedup: prevents re-emitting the same detection ID within 10s
const _yoloEmitted = new Map<string, number>();
setInterval(() => {
  const now = Date.now();
  for (const [k, t] of _yoloEmitted) if (now - t > 10_000) _yoloEmitted.delete(k);
}, 15_000);

/** Broadcast a YOLO detection event */
export function emitYoloDetection(data: Record<string, unknown>): void {
  if (!io) return;
  const id = String(data['id'] ?? '');
  if (id && _yoloEmitted.has(id)) return; // duplicate — suppress
  if (id) _yoloEmitted.set(id, Date.now());
  io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.YOLO_DETECTION, data);
  io.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.YOLO_DETECTION, data);
}

/** Broadcast system health status */
export function emitSystemHealth(data: Record<string, unknown>): void {
  if (!io) return;
  io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.SYSTEM_HEALTH, data);
}
