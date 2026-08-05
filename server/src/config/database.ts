import mongoose from 'mongoose';
import { config } from './env';
import { logger } from './logger';

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 3000;

async function connectWithRetry(retries = 0): Promise<void> {
  try {
    await mongoose.connect(config.MONGO_URI, {
      maxPoolSize: 20,
      minPoolSize: 5,
      socketTimeoutMS: 45000,
      serverSelectionTimeoutMS: 10000,
      heartbeatFrequencyMS: 10000,
    });
    logger.info(`MongoDB connected: ${mongoose.connection.host}`);
  } catch (err) {
    if (retries < MAX_RETRIES) {
      logger.warn(`MongoDB connection attempt ${retries + 1} failed. Retrying in ${RETRY_DELAY_MS}ms...`);
      await new Promise(res => setTimeout(res, RETRY_DELAY_MS));
      return connectWithRetry(retries + 1);
    }
    logger.error('MongoDB connection failed after maximum retries', err);
    process.exit(1);
  }
}

export async function connectDatabase(): Promise<void> {
  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected. Attempting reconnect...');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB reconnected');
  });

  mongoose.connection.on('error', err => {
    logger.error('MongoDB connection error:', err);
  });

  await connectWithRetry();
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  logger.info('MongoDB disconnected gracefully');
}
