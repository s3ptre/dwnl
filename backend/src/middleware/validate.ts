import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';
import { AppError } from '../utils/errors.js';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new AppError('Invalid request payload.', {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          details: result.error.flatten().fieldErrors as Record<string, unknown>,
        })
      );
      return;
    }
    req.body = result.data;
    next();
  };
}
