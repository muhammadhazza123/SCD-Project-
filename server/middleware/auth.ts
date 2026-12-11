import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError, ForbiddenError, UnauthorizedError } from '../errors.ts';
import type { AuthService } from '../services/authService.ts';
import type { UserDTO, UserRole } from '../../shared/types.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserDTO;
  sessionToken?: string;
}

export function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return '';
  }
  return header.slice('Bearer '.length).trim();
}

export function createRequireAuth(authService: AuthService) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    const user = authService.verifySessionToken(token);
    if (!user) {
      next(new UnauthorizedError('Authentication is required.'));
      return;
    }
    req.user = user;
    req.sessionToken = token;
    next();
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('You do not have permission for this operation.'));
      return;
    }
    next();
  };
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      fieldErrors: err.fieldErrors,
    });
    return;
  }

  const correlationId = crypto.randomUUID();
  console.error(`[ClinicCare Error ${correlationId}]`, err);
  res.status(500).json({
    error: 'A server error occurred while processing your request. No changes were committed.',
    code: 'INTERNAL_ERROR',
    correlationId,
  });
}
