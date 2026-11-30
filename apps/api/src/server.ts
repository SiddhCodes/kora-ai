import type { Server } from 'node:http';
import { env } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { ensureVectorIndexes } from './config/vectorIndexes.js';
import { createApp } from './app.js';

async function bootstrap(): Promise<void> {
  await connectDb();
  await connectRedis();
  await ensureVectorIndexes();

  const app = createApp();
  const server: Server = app.listen(env.PORT, () => {
    console.log(
      `[api] Server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[api] Received ${signal}, shutting down gracefully...`);

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    await Promise.allSettled([disconnectDb(), disconnectRedis()]);
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[api] Fatal startup error:', err);
  process.exit(1);
});
