import express from 'express';
import { env } from './config/env.js';
import { downloadManager } from './core/download-manager.js';
import { errorHandler } from './middleware/error-handler.js';
import { apiRateLimiter } from './middleware/rate-limiter.js';
import { corsMiddleware, requestTimeout, securityHeaders } from './middleware/security.js';
import { systemRouter } from './routes/system.routes.js';
import { videoRouter } from './routes/video.routes.js';
import { YouTubeProviderAdapter } from './providers/youtube/youtube.adapter.js';
import { logger } from './utils/logger.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(corsMiddleware);
  app.use(express.json({ limit: '64kb' }));
  app.use(requestTimeout());
  app.use('/api', apiRateLimiter);

  app.use('/api', systemRouter);
  app.use('/api/video', videoRouter);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Endpoint not found.',
        retryable: false,
      },
    });
  });

  app.use(errorHandler);
  return app;
}

const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));

if (env.NODE_ENV !== 'test' && isMainModule) {
  const ytValidation = new YouTubeProviderAdapter().validateStartupConfig();
  if (ytValidation.configured) {
    logger.info('YouTube provider startup validation passed', { mode: ytValidation.mode });
  } else {
    logger.warn('YouTube provider startup validation warning', {
      mode: ytValidation.mode,
      warning: ytValidation.warning,
    });
  }

  const app = createApp();
  downloadManager.startCleanupScheduler();

  const server = app.listen(env.PORT, () => {
    logger.info(`Universal Video Downloader backend listening on port ${env.PORT}`);
  });

  const shutdown = () => {
    logger.info('Shutting down backend server...');
    downloadManager.stopCleanupScheduler();
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
