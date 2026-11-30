import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { env, parseClientOrigins } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.routes.js';
import { chatRouter } from './routes/chat.routes.js';
import { documentRouter } from './routes/document.routes.js';
import { healthRouter } from './routes/health.routes.js';

export function createApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);

  const allowedOrigins = parseClientOrigins(env.CLIENT_URL);
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/documents', documentRouter);
  app.use('/api/chat', chatRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
