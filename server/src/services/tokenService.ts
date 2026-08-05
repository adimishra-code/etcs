import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { UserRole } from '../types/enums';

export interface JWTPayload {
  sub: string;        // userId
  email: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export function signAccessToken(payload: Omit<JWTPayload, 'iat' | 'exp'>): string {
  return jwt.sign(payload, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN as string,
    issuer: 'emergency-platform',
    audience: 'emergency-platform-client',
  } as jwt.SignOptions);
}

export function signRefreshToken(userId: string): string {
  return jwt.sign({ sub: userId }, config.JWT_REFRESH_SECRET, {
    expiresIn: config.JWT_REFRESH_EXPIRES_IN as string,
    issuer: 'emergency-platform',
  } as jwt.SignOptions);
}

export function verifyAccessToken(token: string): JWTPayload {
  return jwt.verify(token, config.JWT_SECRET, {
    issuer: 'emergency-platform',
    audience: 'emergency-platform-client',
  }) as JWTPayload;
}

export function verifyRefreshToken(token: string): { sub: string } {
  return jwt.verify(token, config.JWT_REFRESH_SECRET, {
    issuer: 'emergency-platform',
  }) as { sub: string };
}

export function issueTokenPair(payload: Omit<JWTPayload, 'iat' | 'exp'>): TokenPair {
  return {
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload.sub),
    expiresIn: config.JWT_EXPIRES_IN,
  };
}
