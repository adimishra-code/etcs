import http from 'http';
import { config } from './config/env';
import { logger } from './config/logger';
import { connectDatabase, disconnectDatabase } from './config/database';
import { redis } from './config/redis';
import { createApp } from './app';
import { initializeSocket } from './sockets/socket.server';
import { signalSelectionService } from './services/intelligence/signalSelectionService';

// ── Bootstrap ──────────────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  logger.info(`Starting Emergency Traffic Platform [${config.NODE_ENV}]`);

  // 1. Connect database
  await connectDatabase();

  // 2. Verify Redis (get() is a no-op that confirms connection)
  await redis.ping();
  logger.info('Redis connection verified');

  // 3. Create Express app
  const app = createApp();

  // 4. Create HTTP server
  const server = http.createServer(app);

  // 5. Initialize Socket.IO (must be after HTTP server creation)
  initializeSocket(server);

  // 6. Schedule background jobs
  scheduleJobs();

  // 7. Listen
  server.listen(config.PORT, () => {
    logger.info(`Server listening on port ${config.PORT}`);
    logger.info(`Simulation mode: ${config.SIMULATION_ENABLED ? 'ENABLED' : 'DISABLED'}`);
    logger.info(`YOLO sidecar: ${config.YOLO_ENABLED ? config.YOLO_SIDECAR_URL : 'DISABLED'}`);
  });

  // 8. Graceful shutdown
  registerShutdownHandlers(server);
}

// ── Background jobs ────────────────────────────────────────────────────────

function scheduleJobs(): void {
  // Sweep expired signal overrides every 30 seconds
  setInterval(async () => {
    try {
      const restored = await signalSelectionService.restoreExpiredSignals();
      if (restored > 0) {
        logger.info(`Heartbeat: restored ${restored} expired signal(s) to normal cycle`);
      }
    } catch (err) {
      logger.error('Signal sweep job error:', err);
    }
  }, 30_000);

  // GPS stale-vehicle sweep every 15 seconds
  setInterval(async () => {
    try {
      const { EmergencyVehicle } = await import('./models/EmergencyVehicle');
      const staleThreshold = new Date(Date.now() - config.GPS_UPDATE_STALE_MS * 2);

      await EmergencyVehicle.updateMany(
        {
          lastGpsAt: { $lt: staleThreshold },
          gpsIsFresh: true,
          status: { $in: ['dispatched', 'en_route'] },
        },
        { gpsIsFresh: false }
      );
    } catch (err) {
      logger.error('GPS stale sweep error:', err);
    }
  }, 15_000);

  // Corridor session expiry check every 60 seconds
  setInterval(async () => {
    try {
      const { CorridorSession } = await import('./models/CorridorSession');
      const { CorridorStatus } = await import('./types/enums');
      const { corridorPlannerService } = await import('./services/intelligence/corridorPlannerService');

      const staleAt = new Date(Date.now() - 30 * 60 * 1000); // 30 minutes
      const staleSessions = await CorridorSession.find({
        status: { $in: [CorridorStatus.ACTIVE, CorridorStatus.PENDING] },
        updatedAt: { $lt: staleAt },
      }).lean();

      for (const session of staleSessions) {
        logger.warn(`Auto-closing stale corridor session: ${session._id}`);
        await corridorPlannerService.deactivateCorridor(
          session._id.toString(),
          'auto_expired_no_updates'
        );
      }
    } catch (err) {
      logger.error('Corridor expiry job error:', err);
    }
  }, 60_000);

  logger.info('Background jobs scheduled');
}

// ── Graceful shutdown ──────────────────────────────────────────────────────

function registerShutdownHandlers(server: http.Server): void {
  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`${signal} received — shutting down gracefully`);

    server.close(async () => {
      logger.info('HTTP server closed');
      try {
        await disconnectDatabase();
        await redis.quit();
        logger.info('All connections closed — exiting');
        process.exit(0);
      } catch (err) {
        logger.error('Error during shutdown:', err);
        process.exit(1);
      }
    });

    // Force exit after 15s if graceful shutdown hangs
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 15_000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));

  process.on('uncaughtException', err => {
    logger.error('Uncaught exception:', err);
    process.exit(1);
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection:', reason);
    process.exit(1);
  });
}

// ── Start ──────────────────────────────────────────────────────────────────

bootstrap().catch(err => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});
