import { Request, Response } from 'express';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { providerRegistry } from '../core/provider-registry.js';
import { env } from '../config/env.js';

const execFileAsync = promisify(execFile);

export async function healthCheckController(_req: Request, res: Response): Promise<void> {
  let ffmpegAvailable = false;
  try {
    await execFileAsync(env.FFMPEG_PATH || 'ffmpeg', ['-version'], { timeout: 3000 });
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }

  res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      ffmpegAvailable,
      redisConfigured: Boolean(env.REDIS_URL),
    },
  });
}

export function listPlatformsController(_req: Request, res: Response): void {
  res.status(200).json({
    success: true,
    data: providerRegistry.listCapabilities(),
  });
}
