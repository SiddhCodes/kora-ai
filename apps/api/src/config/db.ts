import mongoose from 'mongoose';
import { env } from './env.js';

export interface ServiceHealth {
  status: 'up' | 'down';
  latencyMs?: number;
  error?: string;
}

export async function connectDb(): Promise<typeof mongoose> {
  mongoose.connection.on('error', (err: Error) => {
    console.error('[mongodb] Connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[mongodb] Disconnected');
  });

  const conn = await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });

  console.log(`[mongodb] Connected to ${conn.connection.host}/${conn.connection.name}`);
  return conn;
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.log('[mongodb] Disconnected cleanly');
  }
}

export async function getMongoHealth(): Promise<ServiceHealth> {
  const start = Date.now();
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return {
        status: 'down',
        error: `Mongoose readyState=${mongoose.connection.readyState}`,
      };
    }

    await mongoose.connection.db.admin().ping();
    return {
      status: 'up',
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      status: 'down',
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Unknown MongoDB healthcheck error',
    };
  }
}
