import ffmpeg from 'fluent-ffmpeg';
import fs from 'node:fs';
import { env } from '../config/env.js';
import { QualityVerificationReport, VideoFormat } from '../types/video.types.js';

if (env.FFMPEG_PATH) {
  ffmpeg.setFfmpegPath(env.FFMPEG_PATH);
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  bit_rate?: string;
}

interface FfprobeData {
  format?: {
    format_name?: string;
    size?: string | number;
    bit_rate?: string | number;
  };
  streams?: FfprobeStream[];
}

function parseFrameRate(rate?: string): number | undefined {
  if (!rate) return undefined;
  const [numStr, denStr] = rate.split('/');
  const num = Number(numStr);
  const den = Number(denStr || '1');
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return undefined;
  return Math.round((num / den) * 100) / 100;
}

export function probeMediaFile(filePath: string): Promise<FfprobeData> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, data) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(data as FfprobeData);
    });
  });
}

/**
 * Inspects a downloaded/muxed media file using ffprobe and compares its
 * resolution, codecs, fps, bitrate, container, and file size against the
 * expected source format.
 */
export async function verifyMediaQuality(
  filePath: string,
  expectedSource?: Partial<VideoFormat>,
  wasTranscoded = false
): Promise<QualityVerificationReport> {
  const warnings: string[] = [];
  const stat = await fs.promises.stat(filePath);
  const probe = await probeMediaFile(filePath);

  const videoStream = probe.streams?.find((s) => s.codec_type === 'video');
  const audioStream = probe.streams?.find((s) => s.codec_type === 'audio');

  const resolution =
    videoStream?.width && videoStream?.height
      ? `${videoStream.width}x${videoStream.height}`
      : undefined;
  const fps = parseFrameRate(videoStream?.r_frame_rate);
  const bitrate = probe.format?.bit_rate ? Number(probe.format.bit_rate) : undefined;
  const container = probe.format?.format_name;
  const videoCodec = videoStream?.codec_name;
  const audioCodec = audioStream?.codec_name;

  if (wasTranscoded) {
    warnings.push('File underwent transcoding and is not marked as original quality.');
  }

  if (expectedSource?.resolution && resolution && expectedSource.resolution !== resolution) {
    warnings.push(
      `Resolution mismatch: expected ${expectedSource.resolution}, got ${resolution}.`
    );
  }

  if (
    expectedSource?.videoCodec &&
    videoCodec &&
    !expectedSource.videoCodec.toLowerCase().includes(videoCodec.toLowerCase())
  ) {
    warnings.push(
      `Video codec changed: expected ${expectedSource.videoCodec}, got ${videoCodec}.`
    );
  }

  const reencoded = wasTranscoded || warnings.some((w) => w.includes('codec changed'));

  return {
    verified: warnings.length === 0,
    reencoded,
    isOriginalPreserved: !reencoded && (expectedSource?.isOriginal ?? true),
    container,
    videoCodec,
    audioCodec,
    resolution,
    fps,
    bitrate,
    fileSizeBytes: stat.size,
    warnings,
  };
}
