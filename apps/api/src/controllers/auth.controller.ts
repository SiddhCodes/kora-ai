import type { CookieOptions, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import type { LoginInput, RegisterInput } from '@kora/shared';
import { env } from '../config/env.js';
import { UserModel, toUserDto, type UserDocument } from '../models/User.js';
import { AppError } from '../utils/errors.js';
import {
  REFRESH_COOKIE_MAX_AGE_MS,
  REFRESH_COOKIE_NAME,
  hashRefreshToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  verifyRefreshTokenHash,
} from '../utils/jwt.js';

const BCRYPT_SALT_ROUNDS = 12;

export function getRefreshCookieOptions(): CookieOptions {
  const isProduction = env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/api/auth',
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  };
}

async function issueAuthSession(
  user: UserDocument,
  res: Response,
): Promise<{ accessToken: string }> {
  const userId = user._id.toString();
  const accessToken = signAccessToken(userId);
  const refreshToken = signRefreshToken(userId);

  user.refreshTokenHash = hashRefreshToken(refreshToken);
  await user.save();

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());
  return { accessToken };
}

export async function register(req: Request, res: Response): Promise<void> {
  const { name, email, password } = req.body as RegisterInput;

  const existing = await UserModel.findOne({ email });
  if (existing) {
    throw AppError.conflict('An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  const user = new UserModel({
    name,
    email,
    passwordHash,
    refreshTokenHash: null,
  });

  const { accessToken } = await issueAuthSession(user, res);

  res.status(201).json({
    user: toUserDto(user),
    accessToken,
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  const { email, password } = req.body as LoginInput;

  const user = await UserModel.findOne({ email });
  if (!user) {
    throw AppError.unauthorized('Invalid email or password');
  }

  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordValid) {
    throw AppError.unauthorized('Invalid email or password');
  }

  const { accessToken } = await issueAuthSession(user, res);

  res.status(200).json({
    user: toUserDto(user),
    accessToken,
  });
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const token = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (!token) {
    throw AppError.unauthorized('Refresh token cookie is missing');
  }

  const payload = verifyRefreshToken(token);
  const user = await UserModel.findById(payload.sub);

  if (!user || !user.refreshTokenHash) {
    throw AppError.unauthorized('Refresh session is invalid or revoked');
  }

  const isMatch = verifyRefreshTokenHash(token, user.refreshTokenHash);
  if (!isMatch) {
    // Invalidate stored session on mismatch to protect against token reuse
    user.refreshTokenHash = null;
    await user.save();
    throw AppError.unauthorized('Refresh session is invalid or revoked');
  }

  const { accessToken } = await issueAuthSession(user, res);

  res.status(200).json({
    user: toUserDto(user),
    accessToken,
  });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const token = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;

  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      await UserModel.updateOne(
        { _id: payload.sub },
        { $set: { refreshTokenHash: null } },
      );
    } catch {
      // Best-effort revocation; cookie is cleared regardless
    }
  }

  const { maxAge: _maxAge, ...clearCookieOpts } = getRefreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE_NAME, clearCookieOpts);

  res.status(200).json({ message: 'Logged out successfully' });
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw AppError.unauthorized();
  }

  res.status(200).json({ user: req.user });
}
