import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';

import { corsOrigins, config } from './config/env';
import { morganStream, logger } from './config/logger';
import { globalErrorHandler, notFoundHandler } from './middleware/errorHandler';

// Route index
import apiRoutes from './routes/index';
// Emergency routes (standalone router registered separately for clarity)
import emergencyRoutes from './routes/emergency.routes';

export function createApp(): Application {
  const app = express();

  // ── Security headers ─────────────────────────────────────────────────────
  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: false, // Managed by CDN/proxy in prod
    })
  );

  // ── CORS ─────────────────────────────────────────────────────────────────
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (curl, mobile apps, server-to-server)
        if (!origin || corsOrigins.includes(origin)) return callback(null, true);
        logger.warn(`Blocked CORS request from: ${origin}`);
        callback(new Error(`Origin ${origin} not allowed by CORS policy`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
    })
  );

  // ── Compression ──────────────────────────────────────────────────────────
  app.use(compression());

  // ── HTTP logging ─────────────────────────────────────────────────────────
  if (config.NODE_ENV !== 'test') {
    app.use(
      morgan(config.NODE_ENV === 'production' ? 'combined' : 'dev', {
        stream: morganStream,
        skip: req => req.path === '/api/health',
      })
    );
  }

  // ── Body parsing ─────────────────────────────────────────────────────────
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // ── Global rate limiter ──────────────────────────────────────────────────
  const globalLimiter = rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    max: config.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests', code: 'RATE_LIMITED' },
    skip: req => req.path === '/api/health',
  });
  app.use('/api', globalLimiter);

  // Tighter rate limit for GPS ingestion (real-time vehicle clients)
  const gpsLimiter = rateLimit({
    windowMs: 60_000,
    max: config.GPS_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'GPS rate limit exceeded', code: 'GPS_RATE_LIMITED' },
  });
  app.use('/api/gps/update', gpsLimiter);

  // ── Trust proxy (for correct IP behind load balancer) ────────────────────
  if (config.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  // ── Routes ───────────────────────────────────────────────────────────────
  app.use('/api', apiRoutes);
  app.use('/api/emergency', emergencyRoutes);

  // ── 404 + global error ───────────────────────────────────────────────────
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}
