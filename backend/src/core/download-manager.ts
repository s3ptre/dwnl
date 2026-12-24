import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { DownloadOptions, DownloadResult, JobStatus } from '../types/video.types.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { detectPlatform } from './platform-detector.js';
import { metadataManager } from './metadata-manager.js';
import { providerRegistry } from './provider-registry.js';

export class DownloadManager {
  private readonly jobs = new Map<string, JobStatus>();
  private cleanupInterval?: NodeJS.Timeout;

  constructor() {
    this.ensureTempDir();
  }

  private ensureTempDir(): void {
    if (!fs.existsSync(env.TMP_DIR)) {
      fs.mkdirSync(env.TMP_DIR, { recursive: true });
    }
  }

  startCleanupScheduler(): void {
    if (this.cleanupInterval) return;
    this.cleanupInterval = setInterval(() => {
      void this.cleanupExpiredTempFiles();
      this.cleanupExpiredJobs();
    }, 60_000);
    this.cleanupInterval.unref();
  }

  stopCleanupScheduler(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = undefined;
    }
  }

  async cleanupExpiredTempFiles(): Promise<number> {
    this.ensureTempDir();
    let removed = 0;
    try {
      const files = await fs.promises.readdir(env.TMP_DIR);
      const now = Date.now();
      for (const file of files) {
        const fullPath = path.join(env.TMP_DIR, file);
        const stat = await fs.promises.stat(fullPath).catch(() => null);
        if (stat && now - stat.mtimeMs > env.TEMP_FILE_TTL_MS) {
          await fs.promises.unlink(fullPath).catch(() => undefined);
          removed++;
        }
      }
    } catch (err) {
      logger.warn('Temp cleanup failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return removed;
  }

  private cleanupExpiredJobs(): void {
    const cutoff = Date.now() - env.TEMP_FILE_TTL_MS;
    for (const [jobId, job] of this.jobs.entries()) {
      if (new Date(job.updatedAt).getTime() < cutoff) {
        this.jobs.delete(jobId);
      }
    }
  }

  getJobStatus(jobId: string): JobStatus {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new AppError(`Job "${jobId}" not found or expired.`, {
        statusCode: 404,
        code: 'VIDEO_NOT_FOUND',
      });
    }
    return job;
  }

  async initiateDownload(
    params: { url?: string; videoId?: string } & DownloadOptions
  ): Promise<{ jobId: string; result: DownloadResult }> {
    const targetUrl =
      params.url || (params.videoId ? metadataManager.resolveUrlByVideoId(params.videoId) : undefined);

    if (!targetUrl) {
      throw new AppError(
        'Either a valid video URL or a recently analyzed videoId is required.',
        { statusCode: 400, code: 'INVALID_URL' }
      );
    }

    const detection = detectPlatform(targetUrl);
    const provider = providerRegistry.getProviderForUrl(targetUrl);
    const jobId = crypto.randomUUID();
    const now = new Date().toISOString();

    this.jobs.set(jobId, {
      jobId,
      status: 'processing',
      progress: 10,
      platform: detection.platform,
      videoId: detection.videoId,
      createdAt: now,
      updatedAt: now,
    });

    try {
      const result = await provider.download(targetUrl, {
        format: params.format,
        quality: params.quality,
        formatId: params.formatId,
        range: params.range,
      });

      this.jobs.set(jobId, {
        jobId,
        status: 'completed',
        progress: 100,
        platform: detection.platform,
        videoId: detection.videoId,
        filename: result.filename,
        createdAt: now,
        updatedAt: new Date().toISOString(),
      });

      return { jobId, result };
    } catch (err) {
      this.jobs.set(jobId, {
        jobId,
        status: 'failed',
        progress: 0,
        platform: detection.platform,
        videoId: detection.videoId,
        error: err instanceof Error ? err.message : 'Download failed',
        createdAt: now,
        updatedAt: new Date().toISOString(),
      });
      throw err;
    }
  }
}

export const downloadManager = new DownloadManager();
