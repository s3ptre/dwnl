import { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      mediaSrc: ["'self'", 'https:'],
    },
  },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
});

const allowedOrigins = env.CORS_ORIGIN.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
      callback(null, true);
      return;
    }
    callback(
      new AppError('Origin not allowed by CORS policy.', {
        statusCode: 403,
        code: 'SSRF_BLOCKED',
      })
    );
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Content-Disposition', 'Content-Length', 'X-Job-Id'],
});

export function requestTimeout(timeoutMs = env.REQUEST_TIMEOUT_MS) {
  return (req: Request, res: Response, next: NextFunction) => {
    const isDownload = req.path.includes('/download');
    const limit = isDownload ? env.DOWNLOAD_TIMEOUT_MS : timeoutMs;
    req.setTimeout(limit);
    res.setTimeout(limit);
    next();
  };
}
