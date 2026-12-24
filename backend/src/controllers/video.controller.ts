import { Request, Response, NextFunction } from 'express';
import { metadataManager } from '../core/metadata-manager.js';
import { downloadManager } from '../core/download-manager.js';
import { logger } from '../utils/logger.js';

export async function analyzeVideoController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { url } = req.body as { url: string };
    const metadata = await metadataManager.analyze(url);
    res.status(200).json({
      success: true,
      data: metadata,
    });
  } catch (err) {
    next(err);
  }
}

export async function downloadVideoController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { url, videoId, format, quality, formatId } = req.body as {
      url?: string;
      videoId?: string;
      format?: 'mp4' | 'webm' | 'mp3' | 'm4a';
      quality?: string;
      formatId?: string;
    };

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;

    const { jobId, result } = await downloadManager.initiateDownload({
      url,
      videoId,
      format,
      quality,
      formatId,
      range: rangeHeader,
    });

    const encodedFilename = encodeURIComponent(result.filename);
    res.status(result.statusCode ?? 200);
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"; filename*=UTF-8''${encodedFilename}`
    );
    res.setHeader('X-Job-Id', jobId);
    res.setHeader('X-Quality-Original', String(result.isOriginal));
    if (result.acceptRanges) {
      res.setHeader('Accept-Ranges', result.acceptRanges);
    }
    if (result.contentRange) {
      res.setHeader('Content-Range', result.contentRange);
    }
    if (result.contentLength !== undefined) {
      res.setHeader('Content-Length', String(result.contentLength));
    }

    let cleaned = false;
    const cleanup = async () => {
      if (cleaned) return;
      cleaned = true;
      if (result.requiresCleanup) {
        await result.requiresCleanup().catch((e) =>
          logger.warn('Stream cleanup error', { error: String(e) })
        );
      }
    };

    res.on('close', () => {
      if (!res.writableEnded) {
        logger.info('Client interrupted download connection; aborting upstream stream', { jobId });
        result.abortUpstream?.();
      }
      if ('destroy' in result.stream && typeof result.stream.destroy === 'function') {
        result.stream.destroy();
      }
      void cleanup();
    });

    res.on('finish', () => {
      void cleanup();
    });

    result.stream.on('error', (streamErr: Error) => {
      logger.error('Download stream error', { error: streamErr.message, jobId });
      void cleanup();
      if (!res.headersSent) {
        res.removeHeader('Content-Disposition');
        res.removeHeader('Content-Length');
        res.removeHeader('Content-Type');
        next(streamErr);
      } else {
        res.end();
      }
    });

    result.stream.pipe(res);
  } catch (err) {
    next(err);
  }
}

export function getJobStatusController(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  try {
    const jobId = String(req.params.jobId);
    const status = downloadManager.getJobStatus(jobId);
    res.status(200).json({
      success: true,
      data: status,
    });
  } catch (err) {
    next(err);
  }
}
