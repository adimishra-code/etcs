import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, JWTPayload } from '../services/tokenService';
import { UserRole } from '../types/enums';
import { AppError } from './errorHandler';

declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload;
    }
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return next(new AppError('No authentication token provided', 401));
  }

  const token = authHeader.slice(7);
  try {
    req.user = verifyAccessToken(token);
    next();
  } catch {
    next(new AppError('Invalid or expired token', 401));
  }
}

export function authorize(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Required roles: ${roles.join(', ')}`,
          403
        )
      );
    }
    next();
  };
}

// Convenience guards
export const isAdmin = authorize(UserRole.ADMIN);
export const isOperator = authorize(UserRole.ADMIN, UserRole.OPERATOR);
export const isAnalytics = authorize(UserRole.ADMIN, UserRole.OPERATOR, UserRole.ANALYTICS);

// Socket.IO authentication — used in socket middleware
export function authenticateSocket(token: string): JWTPayload {
  return verifyAccessToken(token);
}
