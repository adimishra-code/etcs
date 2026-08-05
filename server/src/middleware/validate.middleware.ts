import { Request, Response, NextFunction } from 'express';
import { validationResult } from 'express-validator';
import { AppError } from './errorHandler';

export function validateRequest(req: Request, _res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const messages = errors
      .array()
      .map(e => `${e.type === 'field' ? (e as { path: string }).path + ': ' : ''}${e.msg}`)
      .join('; ');
    return next(new AppError(`Validation failed: ${messages}`, 400, 'VALIDATION_ERROR'));
  }
  next();
}
