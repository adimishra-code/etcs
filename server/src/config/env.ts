import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  // Server
  PORT: z.string().default('4000').transform(Number),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // Database
  MONGO_URI: z.string().min(1, 'MONGO_URI is required'),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),

  // JWT
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  // CORS
  SOCKET_CORS_ORIGIN: z.string().default('http://localhost:3000'),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),

  // Google Maps
  GOOGLE_MAPS_API_KEY: z.string().min(1, 'GOOGLE_MAPS_API_KEY is required'),
  GOOGLE_MAPS_DIRECTIONS_API_KEY: z.string().optional(),
  GOOGLE_MAPS_ROADS_API_KEY: z.string().optional(),

  // Cloud Storage
  CLOUD_STORAGE_PROVIDER: z.enum(['s3', 'gcs', 'minio']).default('s3'),
  CLOUD_STORAGE_BUCKET: z.string().min(1, 'CLOUD_STORAGE_BUCKET is required'),
  CLOUD_STORAGE_REGION: z.string().default('ap-southeast-2'),
  CLOUD_ACCESS_KEY: z.string().min(1, 'CLOUD_ACCESS_KEY is required'),
  CLOUD_SECRET_KEY: z.string().min(1, 'CLOUD_SECRET_KEY is required'),
  CLOUD_ENDPOINT_URL: z.string().optional(),
  CLOUD_PUBLIC_BASE_URL: z.string().min(1, 'CLOUD_PUBLIC_BASE_URL is required'),
  UPLOAD_MAX_SIZE_MB: z.string().default('100').transform(Number),

  // GPS / Corridor
  GPS_UPDATE_STALE_MS: z.string().default('8000').transform(Number),
  GPS_HEARTBEAT_INTERVAL_MS: z.string().default('3000').transform(Number),
  GPS_CONFIDENCE_THRESHOLD: z.string().default('0.65').transform(Number),
  ROUTE_RECALCULATION_INTERVAL_MS: z.string().default('10000').transform(Number),
  CORRIDOR_LOOKAHEAD_SIGNALS: z.string().default('5').transform(Number),
  CORRIDOR_PRE_GREEN_SECONDS: z.string().default('15').transform(Number),
  TRAFFIC_PREDICTION_WINDOW_MINUTES: z.string().default('10').transform(Number),
  REROUTE_IMPROVEMENT_THRESHOLD_PERCENT: z.string().default('15').transform(Number),
  SIGNAL_CONTROL_RADIUS_METERS: z.string().default('500').transform(Number),

  // Simulation
  SIMULATION_ENABLED: z.string().default('true').transform(v => v === 'true'),
  SIMULATION_DEFAULT_SPEED_KMH: z.string().default('60').transform(Number),

  // YOLO
  YOLO_SIDECAR_URL: z.string().default('http://localhost:8001'),
  YOLO_WEBHOOK_SECRET: z.string().default(''),
  YOLO_ENABLED: z.string().default('true').transform(v => v === 'true'),
  YOLO_CONFIDENCE_THRESHOLD: z.string().default('0.6').transform(Number),

  // Logging
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug', 'verbose']).default('info'),
  LOG_DIR: z.string().default('./logs'),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.string().default('60000').transform(Number),
  RATE_LIMIT_MAX_REQUESTS: z.string().default('500').transform(Number),
  GPS_RATE_LIMIT_MAX: z.string().default('120').transform(Number),

  // Bull Queue
  QUEUE_REDIS_URL: z.string().default('redis://localhost:6379'),
});

const _parsed = envSchema.safeParse(process.env);

if (!_parsed.success) {
  console.error('❌ Invalid environment configuration:');
  _parsed.error.issues.forEach(issue => {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const config = _parsed.data;
export type Config = typeof config;

// Derived helpers
export const isDev = config.NODE_ENV === 'development';
export const isProd = config.NODE_ENV === 'production';
export const isTest = config.NODE_ENV === 'test';
export const corsOrigins = config.CORS_ALLOWED_ORIGINS.split(',').map(o => o.trim());
