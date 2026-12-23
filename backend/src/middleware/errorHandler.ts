import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { databaseUpdateRequired, isMissingStructure } from '../utils/late-columns.js';

export function errorHandler(
  err: Error | AppError,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  next: NextFunction
): void {
  if (err instanceof ZodError) {
    const formattedErrors = err.errors.map((e) => ({
      path: e.path.join('.'),
      message: e.message,
      code: e.code,
    }));
    res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed',
        details: formattedErrors,
      },
    });
    return;
  }

  // Friendly handling for Prisma interactive transaction timeout / closed transaction errors (never leak local paths)
  const rawMessage = String(err?.message || '');
  if (
    !(err instanceof AppError) &&
    ((err as any)?.code === 'P2028' ||
      rawMessage.includes('Transaction already closed') ||
      rawMessage.includes('expired transaction'))
  ) {
    logger.error('Prisma Transaction Timeout', { method: req.method, path: req.originalUrl || req.url, error: rawMessage });
    res.status(503).json({
      success: false,
      error: {
        code: 'DATABASE_TRANSACTION_TIMEOUT',
        message: 'Database transaction timed out due to network latency. Please retry your request.',
      },
    });
    return;
  }

  // A table or column of a migration that has not been applied: say so instead of showing a database error.
  if (!(err instanceof AppError) && isMissingStructure(err)) {
    logger.error('Database structure is older than the code', { method: req.method, path: req.originalUrl || req.url, error: rawMessage });
    err = databaseUpdateRequired();
  }

  const isOperational = err instanceof AppError && err.isOperational;
  const statusCode = err instanceof AppError ? err.statusCode : 500;
  const errorCode = err instanceof AppError ? err.code : 'INTERNAL_SERVER_ERROR';
  const details = err instanceof AppError ? err.details : undefined;

  // Log error with request context
  const errorMeta: Record<string, unknown> = {
    method: req.method,
    path: req.originalUrl || req.url,
    ip: req.ip,
    statusCode,
    errorCode,
  };

  if (!isOperational) {
    logger.error(`Unhandled Exception: ${err.message}`, {
      ...errorMeta,
      stack: err.stack,
    });
  } else {
    logger.warn(`Operational Error: ${err.message}`, errorMeta);
  }

  // Consistent API error response envelope
  res.status(statusCode).json({
    success: false,
    error: {
      code: errorCode,
      message: isOperational || process.env.NODE_ENV !== 'production'
        ? err.message
        : 'An unexpected internal error occurred. Please contact support.',
      ...(details ? { details } : {}),
      ...(process.env.NODE_ENV === 'development' && !isOperational ? { stack: err.stack } : {}),
    },
  });
}

