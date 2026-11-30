import type { NextFunction, Request, Response } from 'express';
import { UserModel, toUserDto } from '../models/User.js';
import { AppError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/jwt.js';

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw AppError.unauthorized('Missing or invalid Authorization header');
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw AppError.unauthorized('Missing bearer token');
  }

  const payload = verifyAccessToken(token);
  const user = await UserModel.findById(payload.sub);
  if (!user) {
    throw AppError.unauthorized('User associated with token no longer exists');
  }

  req.user = toUserDto(user);
  req.userId = user._id.toString();
  next();
}
