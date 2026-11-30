import type { UserDto } from '@kora/shared';

declare global {
  namespace Express {
    interface Request {
      user?: UserDto;
      userId?: string;
    }
  }
}

export {};
