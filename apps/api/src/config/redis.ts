import { Redis } from 'ioredis';
import { env } from './env.js';
import type { ServiceHealth } from './db.js';

let lastRedisErrorLog = 0;

export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 2,
  enableReadyCheck: true,
  retryStrategy(times: number) {
    return Math.min(times * 500, 5000);
  },
});

redis.on('connect', () => {
  console.log('[redis] TCP connection established');
});

redis.on('ready', () => {
  console.log('[redis] Client ready');
});

redis.on('error', (err: Error) => {
  const now = Date.now();
  if (now - lastRedisErrorLog > 5000) {
    lastRedisErrorLog = now;
    console.error('[redis] Client error:', err.message);
  }
});

redis.on('close', () => {
  console.warn('[redis] Connection closed');
});

export async function connectRedis(): Promise<void> {
  try {
    await redis.connect();
    await redis.ping();
  } catch (err) {
    console.error(
      '[redis] Initial connection failed (cache degraded):',
      err instanceof Error ? err.message : String(err),
    );
  }
}

export async function disconnectRedis(): Promise<void> {
  if (redis.status === 'end') {
    return;
  }
  try {
    await redis.quit();
    console.log('[redis] Disconnected cleanly');
  } catch {
    redis.disconnect();
  }
}

export async function getRedisHealth(): Promise<ServiceHealth> {
  const start = Date.now();
  try {
    if (redis.status !== 'ready') {
      return {
        status: 'down',
        error: `Redis status=${redis.status}`,
      };
    }

    const pong = await Promise.race([
      redis.ping(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Redis ping timeout')), 2000),
      ),
    ]);

    return {
      status: pong === 'PONG' ? 'up' : 'down',
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      status: 'down',
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Unknown Redis healthcheck error',
    };
  }
}
