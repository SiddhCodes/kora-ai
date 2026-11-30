import { Router, type Request, type Response } from 'express';
import { getMongoHealth } from '../config/db.js';
import { getRedisHealth } from '../config/redis.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req: Request, res: Response) => {
  const [mongodb, redis] = await Promise.all([
    getMongoHealth(),
    getRedisHealth(),
  ]);

  const allUp = mongodb.status === 'up' && redis.status === 'up';

  res.status(allUp ? 200 : 503).json({
    status: allUp ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    services: {
      mongodb,
      redis,
    },
  });
});
