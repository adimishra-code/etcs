import Redis from 'ioredis';
import { config } from './env';
import { logger } from './logger';

class RedisClient {
  private static instance: Redis | null = null;

  static getInstance(): Redis {
    if (!RedisClient.instance) {
      RedisClient.instance = new Redis(config.REDIS_URL, {
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
        lazyConnect: false,
        retryStrategy: (times: number) => {
          if (times > 10) {
            logger.error('Redis max retries exceeded');
            return null;
          }
          return Math.min(times * 500, 5000);
        },
      });

      RedisClient.instance.on('connect', () => logger.info('Redis connected'));
      RedisClient.instance.on('error', err => logger.error('Redis error:', err));
      RedisClient.instance.on('reconnecting', () => logger.warn('Redis reconnecting...'));
    }
    return RedisClient.instance;
  }

  static async disconnect(): Promise<void> {
    if (RedisClient.instance) {
      await RedisClient.instance.quit();
      RedisClient.instance = null;
      logger.info('Redis disconnected gracefully');
    }
  }
}

export const redis = RedisClient.getInstance();

// Typed key namespaces for the hot state cache
export const REDIS_KEYS = {
  vehicleLiveState: (id: string) => `vehicle:live:${id}`,
  signalState: (id: string) => `signal:state:${id}`,
  corridorSession: (id: string) => `corridor:session:${id}`,
  activeCorridors: () => 'corridors:active',
  vehicleHeartbeat: (id: string) => `vehicle:heartbeat:${id}`,
  routeCache: (vehicleId: string) => `route:cache:${vehicleId}`,
  trafficSnapshot: (junctionId: string) => `traffic:${junctionId}`,
  simSession: (id: string) => `sim:session:${id}`,
} as const;

export const REDIS_TTL = {
  vehicleLiveState: 60,
  signalState: 300,
  corridorSession: 3600,
  routeCache: 120,
  trafficSnapshot: 60,
  heartbeat: 30,
} as const;
