import { Router } from 'express';
import { LoginSchema, RegisterSchema } from '@kora/shared';
import * as authController from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validateBody } from '../middleware/validate.js';

export const authRouter = Router();

authRouter.post(
  '/register',
  validateBody(RegisterSchema),
  authController.register,
);
authRouter.post('/login', validateBody(LoginSchema), authController.login);
authRouter.post('/refresh', authController.refresh);
authRouter.post('/logout', authController.logout);
authRouter.get('/me', requireAuth, authController.me);
