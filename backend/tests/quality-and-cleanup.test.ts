import { describe, it, expect, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpeg from 'fluent-ffmpeg';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../src/config/env.js';
import { verifyMediaQuality } from '../src/core/quality-verifier.js';
import { downloadManager } from '../src/core/download-manager.js';

const execFileAsync = promisify(execFile);

describe('Quality Verification & Temp File Cleanup', () => {
  const testDir = path.join(env.TMP_DIR, 'vitest-media');
  const sourceMp4 = path.join(testDir, 'source.mp4');
  const muxedMp4 = path.join(testDir, 'muxed.mp4');

  afterAll(async () => {
    await fs.promises.rm(testDir, { recursive: true, force: true });
  });

  it('verifies media quality and lossless stream-copy muxing via ffprobe', async () => {
    await fs.promises.mkdir(testDir, { recursive: true });

    // Generate a 1-second 640x360 H.264 + AAC test clip
    await execFileAsync(env.FFMPEG_PATH || 'ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=1:size=640x360:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=1',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      sourceMp4,
    ]);

    // Stream-copy remux (-c copy) to verify zero quality loss
    await new Promise<void>((resolve, reject) => {
      ffmpeg()
        .input(sourceMp4)
        .outputOptions(['-c copy'])
        .save(muxedMp4)
        .on('end', () => resolve())
        .on('error', reject);
    });

    const report = await verifyMediaQuality(
      muxedMp4,
      {
        resolution: '640x360',
        videoCodec: 'h264',
        isOriginal: true,
      },
      false
    );

    expect(report.verified).toBe(true);
    expect(report.reencoded).toBe(false);
    expect(report.isOriginalPreserved).toBe(true);
    expect(report.resolution).toBe('640x360');
    expect(report.videoCodec).toBe('h264');
    expect(report.audioCodec).toBe('aac');
    expect(report.fps).toBe(30);
    expect(report.fileSizeBytes).toBeGreaterThan(0);
  }, 20000);

  it('cleans up expired temporary files', async () => {
    await fs.promises.mkdir(env.TMP_DIR, { recursive: true });
    const expiredFile = path.join(env.TMP_DIR, 'expired-test-file.tmp');
    await fs.promises.writeFile(expiredFile, 'stale-data');

    // Backdate mtime beyond TEMP_FILE_TTL_MS
    const oldTime = new Date(Date.now() - env.TEMP_FILE_TTL_MS - 10_000);
    await fs.promises.utimes(expiredFile, oldTime, oldTime);

    const removed = await downloadManager.cleanupExpiredTempFiles();
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(fs.existsSync(expiredFile)).toBe(false);
  });
});
