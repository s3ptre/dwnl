import { Innertube } from 'youtubei.js';
import ffmpeg from 'fluent-ffmpeg';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import { env } from '../../config/env.js';
import { detectPlatform } from '../../core/platform-detector.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import {
  DownloadOptions,
  DownloadResult,
  VideoFormat,
  VideoMetadata,
} from '../../types/video.types.js';
import { YouTubeProviderAdapter } from './youtube.adapter.js';

if (env.FFMPEG_PATH) {
  ffmpeg.setFfmpegPath(env.FFMPEG_PATH);
}

let innertubePromise: Promise<Innertube> | null = null;
function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      generate_session_locally: true,
      ...(env.YOUTUBE_PO_TOKEN ? { po_token: env.YOUTUBE_PO_TOKEN } : {}),
      ...(env.YOUTUBE_VISITOR_DATA ? { visitor_data: env.YOUTUBE_VISITOR_DATA } : {}),
    });
  }
  return innertubePromise;
}

interface InnertubeFormat {
  itag: number;
  url?: string;
  width?: number;
  height?: number;
  fps?: number;
  quality_label?: string;
  bitrate?: number;
  content_length?: number;
  mime_type?: string;
  has_video?: boolean;
  has_audio?: boolean;
  decipher: (player?: unknown) => Promise<string>;
}

function parseCodec(mimeType?: string): string | undefined {
  const match = mimeType?.match(/codecs="([^"]+)"/);
  return match?.[1];
}

function sanitizeFilename(name: string): string {
  return (
    name
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'video'
  );
}

function mapInnertubeError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes('private')) {
    return new AppError('This YouTube video is private and cannot be accessed.', {
      statusCode: 403,
      code: 'VIDEO_PRIVATE',
    });
  }
  if (lower.includes('unavailable') || lower.includes('removed') || lower.includes('not found')) {
    return new AppError('This YouTube video is unavailable or has been deleted.', {
      statusCode: 404,
      code: 'VIDEO_DELETED',
    });
  }
  if (lower.includes('sign in') || lower.includes('age') || lower.includes('login') || lower.includes('drm')) {
    return new AppError(
      'This video requires authentication, age verification, or is protected by access restrictions.',
      {
        statusCode: 403,
        code: 'VIDEO_RESTRICTED',
      }
    );
  }
  return new AppError(`Failed to retrieve YouTube video information: ${msg}`, {
    statusCode: 502,
    code: 'PROVIDER_ERROR',
    retryable: true,
  });
}

async function fetchYoutubeOEmbed(videoUrl: string) {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as {
      title?: string;
      author_name?: string;
      author_url?: string;
      thumbnail_url?: string;
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class YouTubeService {
  private async getVideoInfo(videoId: string) {
    const yt = await getInnertube();
    const info = await yt.getBasicInfo(videoId, { client: 'IOS' });

    const playability = info.playability_status;
    if (playability && playability.status && playability.status !== 'OK') {
      const reason = playability.reason || playability.status;
      const lower = reason.toLowerCase();
      if (lower.includes('private')) {
        throw new AppError('This YouTube video is private and cannot be accessed.', {
          statusCode: 403,
          code: 'VIDEO_PRIVATE',
        });
      }
      if (lower.includes('unavailable') || lower.includes('removed')) {
        throw new AppError('This YouTube video is unavailable or has been deleted.', {
          statusCode: 404,
          code: 'VIDEO_DELETED',
        });
      }
      if (lower.includes('sign in') || lower.includes('age') || lower.includes('bot') || lower.includes('confirm')) {
        throw new AppError(reason, { statusCode: 403, code: 'VIDEO_RESTRICTED' });
      }
      throw new AppError(reason, { statusCode: 403, code: 'VIDEO_RESTRICTED' });
    }

    return { yt, info };
  }

  async getMetadata(rawUrl: string): Promise<VideoMetadata> {
    const detection = detectPlatform(rawUrl);
    if (detection.platform !== 'youtube') {
      throw new AppError('URL is not a valid YouTube link.', {
        statusCode: 400,
        code: 'INVALID_URL',
      });
    }

    try {
      const { info } = await this.getVideoInfo(detection.videoId);
      const basic = info.basic_info;

      const muxed = (info.streaming_data?.formats ?? []) as unknown as InnertubeFormat[];
      const adaptive = (info.streaming_data?.adaptive_formats ?? []) as unknown as InnertubeFormat[];
      const formats = this.extractFormats(muxed, adaptive);

      const bestThumb =
        basic.thumbnail?.slice().sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ??
        `https://i.ytimg.com/vi/${detection.videoId}/hqdefault.jpg`;

      return {
        platform: 'youtube',
        videoId: detection.videoId,
        originalUrl: rawUrl,
        resolvedUrl: detection.normalizedUrl,
        title: basic.title || `YouTube Video ${detection.videoId}`,
        description: basic.short_description ?? undefined,
        thumbnailUrl: bestThumb,
        durationSeconds: basic.duration ?? undefined,
        creator: {
          name: basic.author || basic.channel?.name || 'YouTube Creator',
          channelUrl: basic.channel?.url ?? undefined,
        },
        formats,
        originalAvailable: formats.some((f) => f.isOriginal),
        noWatermarkAvailable: true,
        analyzedAt: new Date().toISOString(),
      };
    } catch (err) {
      const mapped = mapInnertubeError(err);
      if (
        mapped.code === 'VIDEO_PRIVATE' ||
        mapped.code === 'VIDEO_DELETED' ||
        mapped.code === 'VIDEO_RESTRICTED'
      ) {
        throw mapped;
      }

      const oembed = await fetchYoutubeOEmbed(detection.normalizedUrl);
      if (oembed) {
        logger.warn('Innertube getBasicInfo failed, returning oEmbed metadata only', {
          videoId: detection.videoId,
          reason: mapped.message,
        });
        return {
          platform: 'youtube',
          videoId: detection.videoId,
          originalUrl: rawUrl,
          resolvedUrl: detection.normalizedUrl,
          title: oembed.title || `YouTube Video ${detection.videoId}`,
          thumbnailUrl:
            oembed.thumbnail_url || `https://i.ytimg.com/vi/${detection.videoId}/hqdefault.jpg`,
          creator: {
            name: oembed.author_name || 'YouTube Creator',
            channelUrl: oembed.author_url,
          },
          formats: [],
          originalAvailable: false,
          noWatermarkAvailable: true,
          analyzedAt: new Date().toISOString(),
        };
      }

      throw mapped;
    }
  }

  private extractFormats(
    muxedRaw: InnertubeFormat[],
    adaptiveRaw: InnertubeFormat[]
  ): VideoFormat[] {
    const formats: VideoFormat[] = [];
    const seen = new Set<string>();

    // 1. Native muxed MP4 formats (if provided by client)
    const muxedMp4 = muxedRaw
      .filter((f) => f.has_video && f.has_audio && f.mime_type?.includes('video/mp4') && f.url)
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0));

    muxedMp4.forEach((f, idx) => {
      const quality = f.quality_label || `${f.height ?? 360}p`;
      const key = `mp4-muxed-${quality}`;
      if (seen.has(key)) return;
      seen.add(key);

      formats.push({
        formatId: `yt-itag-${f.itag}`,
        label: idx === 0 ? `Original MP4 (${quality})` : `MP4 ${quality}`,
        format: 'mp4',
        container: 'mp4',
        quality,
        resolution: f.width && f.height ? `${f.width}x${f.height}` : quality,
        fps: f.fps,
        bitrate: f.bitrate,
        videoCodec: parseCodec(f.mime_type),
        fileSizeBytes: f.content_length,
        hasVideo: true,
        hasAudio: true,
        hasWatermark: false,
        isOriginal: idx === 0,
        isBestAvailable: idx === 0,
        requiresTranscoding: false,
        mimeType: 'video/mp4',
      });
    });

    // 2. Compatible adaptive MP4 video + M4A audio (stream-copy muxed with -c copy, zero re-encoding)
    const bestM4aAudio = adaptiveRaw
      .filter((f) => f.has_audio && !f.has_video && f.mime_type?.includes('audio/mp4') && f.url)
      .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];

    const adaptiveMp4 = adaptiveRaw
      .filter(
        (f) =>
          f.has_video &&
          !f.has_audio &&
          f.mime_type?.includes('video/mp4') &&
          f.url &&
          (f.height ?? 0) >= 360
      )
      .sort((a, b) => {
        const hDiff = (b.height ?? 0) - (a.height ?? 0);
        if (hDiff !== 0) return hDiff;
        const fpsDiff = (b.fps ?? 0) - (a.fps ?? 0);
        if (fpsDiff !== 0) return fpsDiff;
        // Prefer H.264 (avc1) over AV1 when same resolution/fps for widest player compatibility
        const aAvc = a.mime_type?.includes('avc1') ? 1 : 0;
        const bAvc = b.mime_type?.includes('avc1') ? 1 : 0;
        return bAvc - aAvc;
      });

    if (bestM4aAudio) {
      for (const f of adaptiveMp4) {
        const quality = f.quality_label || `${f.height}p`;
        const key = `mp4-adaptive-${quality}`;
        if (seen.has(key) || seen.has(`mp4-muxed-${quality}`)) continue;
        seen.add(key);

        const isTop = formats.length === 0;
        const combinedSize =
          f.content_length && bestM4aAudio.content_length
            ? f.content_length + bestM4aAudio.content_length
            : f.content_length;

        formats.push({
          formatId: `yt-mux-${f.itag}`,
          label: isTop ? `Original Quality MP4 (${quality})` : `MP4 (${quality} Stream-Copy)`,
          format: 'mp4',
          container: 'mp4',
          quality,
          resolution: f.width && f.height ? `${f.width}x${f.height}` : quality,
          fps: f.fps,
          bitrate: f.bitrate,
          videoCodec: parseCodec(f.mime_type),
          audioCodec: parseCodec(bestM4aAudio.mime_type),
          fileSizeBytes: combinedSize,
          hasVideo: true,
          hasAudio: true,
          hasWatermark: false,
          isOriginal: isTop,
          isBestAvailable: isTop,
          requiresTranscoding: false, // Pure -c copy stream-copy muxing
          mimeType: 'video/mp4',
        });
      }
    }

    // 3. Audio-only native M4A (original) and MP3 (FFmpeg extraction)
    if (bestM4aAudio) {
      const audioKbps = bestM4aAudio.bitrate ? Math.round(bestM4aAudio.bitrate / 1000) : 128;
      formats.push({
        formatId: `yt-audio-m4a-${bestM4aAudio.itag}`,
        label: `Original Audio M4A (${audioKbps}kbps)`,
        format: 'm4a',
        container: 'm4a',
        quality: 'audio',
        bitrate: bestM4aAudio.bitrate,
        audioCodec: parseCodec(bestM4aAudio.mime_type),
        fileSizeBytes: bestM4aAudio.content_length,
        hasVideo: false,
        hasAudio: true,
        hasWatermark: false,
        isOriginal: true,
        isBestAvailable: false,
        requiresTranscoding: false,
        mimeType: 'audio/mp4',
      });

      formats.push({
        formatId: `yt-audio-mp3-${bestM4aAudio.itag}`,
        label: 'Audio MP3 (Transcoded 192kbps)',
        format: 'mp3',
        container: 'mp3',
        quality: 'audio',
        bitrate: 192000,
        audioCodec: 'mp3',
        fileSizeBytes: bestM4aAudio.content_length,
        hasVideo: false,
        hasAudio: true,
        hasWatermark: false,
        isOriginal: false,
        isBestAvailable: false,
        requiresTranscoding: true,
        mimeType: 'audio/mpeg',
      });
    }

    return formats;
  }

  private async fetchMediaStream(
    mediaUrl: string,
    expectedLength?: number
  ): Promise<{
    stream: Readable;
    contentLength?: number;
  }> {
    const CHUNK_SIZE = 1024 * 1024; // 1MB max chunk size for YouTube IOS Range streaming

    // Pre-flight check before streaming headers are sent: verify YouTube doesn't block offset 1MB
    if (expectedLength === undefined || expectedLength > CHUNK_SIZE) {
      const probeEnd =
        expectedLength !== undefined
          ? Math.min(CHUNK_SIZE + 524287, expectedLength - 1)
          : CHUNK_SIZE + 524287;
      const probeRes = await fetch(mediaUrl, {
        headers: { Range: `bytes=${CHUNK_SIZE}-${probeEnd}` },
      });
      await probeRes.body?.cancel().catch(() => undefined);

      if (probeRes.status === 403) {
        throw new AppError(
          'YouTube blocked full-stream access (Proof-of-Origin required). Configure YOUTUBE_PO_TOKEN + YOUTUBE_VISITOR_DATA or YOUTUBE_PROVIDER_API_URL in backend/.env.',
          {
            statusCode: 403,
            code: 'VIDEO_RESTRICTED',
            retryable: false,
          }
        );
      }
    }

    async function* streamChunks() {
      let start = 0;
      let total = expectedLength;

      while (total === undefined || start < total) {
        const end = total !== undefined ? Math.min(start + CHUNK_SIZE - 1, total - 1) : start + CHUNK_SIZE - 1;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), env.DOWNLOAD_TIMEOUT_MS);

        try {
          const res = await fetch(mediaUrl, {
            signal: controller.signal,
            headers: {
              Range: `bytes=${start}-${end}`,
            },
          });

          if (res.status === 416) {
            break;
          }

          if (!res.ok || !res.body) {
            throw new AppError(`Upstream YouTube media returned HTTP ${res.status}.`, {
              statusCode: res.status === 403 ? 410 : 502,
              code: res.status === 403 ? 'EXPIRED_URL' : 'PROVIDER_ERROR',
              retryable: true,
            });
          }

          if (total === undefined) {
            const cr = res.headers.get('content-range');
            const match = cr?.match(/\/(\d+)$/);
            if (match) {
              total = Number(match[1]);
            }
          }

          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length === 0) break;
          yield buf;
          start += buf.length;

          if (res.status === 200 || (total === undefined && buf.length < CHUNK_SIZE)) {
            break;
          }
        } finally {
          clearTimeout(timer);
        }
      }
    }

    return {
      stream: Readable.from(streamChunks()),
      contentLength: expectedLength,
    };
  }

  async download(rawUrl: string, options: DownloadOptions): Promise<DownloadResult> {
    const detection = detectPlatform(rawUrl);
    const adapter = new YouTubeProviderAdapter();

    // 0. Authorized external YouTube provider adapter (preferred when configured)
    if (adapter.isConfigured()) {
      return adapter.streamFromProvider(detection.normalizedUrl, detection.videoId, options);
    }

    logger.info('YouTube native Innertube selected', {
      provider: 'youtube-innertube',
      poTokenConfigured: Boolean(env.YOUTUBE_PO_TOKEN && env.YOUTUBE_VISITOR_DATA),
      videoId: detection.videoId,
    });

    const { yt, info } = await this.getVideoInfo(detection.videoId);

    const muxed = (info.streaming_data?.formats ?? []) as unknown as InnertubeFormat[];
    const adaptive = (info.streaming_data?.adaptive_formats ?? []) as unknown as InnertubeFormat[];
    const baseName = sanitizeFilename(info.basic_info.title || detection.videoId);
    const maxBytes = env.MAX_DOWNLOAD_SIZE_MB * 1024 * 1024;

    const bestM4aAudio = adaptive
      .filter((f) => f.has_audio && !f.has_video && f.mime_type?.includes('audio/mp4') && f.url)
      .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];

    // 1. Native M4A audio stream (zero re-encoding)
    if (options.format === 'm4a' || options.formatId?.startsWith('yt-audio-m4a-')) {
      if (!bestM4aAudio) {
        throw new AppError('No native M4A audio stream available for this video.', {
          statusCode: 404,
          code: 'FORMAT_UNAVAILABLE',
        });
      }
      const url = await bestM4aAudio.decipher(yt.session.player);
      const { stream, contentLength } = await this.fetchMediaStream(url, bestM4aAudio.content_length);
      return {
        stream,
        filename: `${baseName}.m4a`,
        mimeType: 'audio/mp4',
        contentLength,
        isOriginal: true,
      };
    }

    // 2. Audio MP3 extraction via FFmpeg
    if (options.format === 'mp3' || options.formatId?.startsWith('yt-audio-mp3-')) {
      if (!bestM4aAudio) {
        throw new AppError('No audio stream available for this video.', {
          statusCode: 404,
          code: 'FORMAT_UNAVAILABLE',
        });
      }
      const url = await bestM4aAudio.decipher(yt.session.player);
      const { stream: audioStream } = await this.fetchMediaStream(url);
      const output = new PassThrough();

      ffmpeg(audioStream)
        .noVideo()
        .audioCodec('libmp3lame')
        .audioBitrate(192)
        .format('mp3')
        .on('error', (err) => {
          output.destroy(err);
        })
        .pipe(output, { end: true });

      return {
        stream: output,
        filename: `${baseName}.mp3`,
        mimeType: 'audio/mpeg',
        isOriginal: false,
      };
    }

    // 3. Native muxed MP4 if requested or available
    if (options.formatId?.startsWith('yt-itag-')) {
      const itag = Number(options.formatId.replace('yt-itag-', ''));
      const chosen = muxed.find((f) => f.itag === itag);
      if (!chosen || !chosen.url) {
        throw new AppError('Requested MP4 format is not available.', {
          statusCode: 404,
          code: 'FORMAT_UNAVAILABLE',
        });
      }
      if (chosen.content_length && chosen.content_length > maxBytes) {
        throw new AppError(`File exceeds maximum size limit of ${env.MAX_DOWNLOAD_SIZE_MB}MB.`, {
          statusCode: 413,
          code: 'FILE_TOO_LARGE',
        });
      }
      const url = await chosen.decipher(yt.session.player);
      const { stream, contentLength } = await this.fetchMediaStream(url);
      return {
        stream,
        filename: `${baseName}_${chosen.quality_label || 'original'}.mp4`,
        mimeType: 'video/mp4',
        contentLength,
        isOriginal: true,
      };
    }

    // 4. Adaptive MP4 video + M4A audio stream-copy muxing (-c copy, strictly zero re-encoding)
    let videoFormat: InnertubeFormat | undefined;
    if (options.formatId?.startsWith('yt-mux-')) {
      const itag = Number(options.formatId.replace('yt-mux-', ''));
      videoFormat = adaptive.find((f) => f.itag === itag && f.url);
    } else {
      videoFormat = adaptive
        .filter((f) => f.has_video && !f.has_audio && f.mime_type?.includes('video/mp4') && f.url)
        .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
    }

    if (!videoFormat || !bestM4aAudio) {
      throw new AppError(
        'Compatible MP4 video and M4A audio streams are not available for lossless stream-copy muxing.',
        {
          statusCode: 404,
          code: 'FORMAT_UNAVAILABLE',
        }
      );
    }

    const estimatedTotal = (videoFormat.content_length ?? 0) + (bestM4aAudio.content_length ?? 0);
    if (estimatedTotal > maxBytes) {
      throw new AppError(
        `Estimated file size (${Math.round(estimatedTotal / 1024 / 1024)}MB) exceeds the ${env.MAX_DOWNLOAD_SIZE_MB}MB limit. Choose a lower resolution or increase MAX_DOWNLOAD_SIZE_MB.`,
        {
          statusCode: 413,
          code: 'FILE_TOO_LARGE',
        }
      );
    }

    await fs.promises.mkdir(env.TMP_DIR, { recursive: true });
    const tempId = crypto.randomUUID();
    const videoTmp = path.join(env.TMP_DIR, `${tempId}-v.mp4`);
    const audioTmp = path.join(env.TMP_DIR, `${tempId}-a.m4a`);
    const outTmp = path.join(env.TMP_DIR, `${tempId}-out.mp4`);

    const cleanup = async () => {
      await Promise.allSettled([
        fs.promises.unlink(videoTmp),
        fs.promises.unlink(audioTmp),
        fs.promises.unlink(outTmp),
      ]);
    };

    try {
      const [videoUrl, audioUrl] = await Promise.all([
        videoFormat.decipher(yt.session.player),
        bestM4aAudio.decipher(yt.session.player),
      ]);

      const [vRes, aRes] = await Promise.all([
        this.fetchMediaStream(videoUrl, videoFormat.content_length),
        this.fetchMediaStream(audioUrl, bestM4aAudio.content_length),
      ]);

      await Promise.all([
        this.pipeToFile(vRes.stream, videoTmp, maxBytes),
        this.pipeToFile(aRes.stream, audioTmp, maxBytes),
      ]);

      await new Promise<void>((resolve, reject) => {
        ffmpeg()
          .input(videoTmp)
          .input(audioTmp)
          .outputOptions(['-c copy', '-movflags +faststart'])
          .save(outTmp)
          .on('end', () => resolve())
          .on('error', (err) => reject(err));
      });

      const stat = await fs.promises.stat(outTmp);
      if (stat.size > maxBytes) {
        await cleanup();
        throw new AppError(`File exceeds maximum size limit of ${env.MAX_DOWNLOAD_SIZE_MB}MB.`, {
          statusCode: 413,
          code: 'FILE_TOO_LARGE',
        });
      }

      const labelTag = sanitizeFilename(videoFormat.quality_label || `${videoFormat.height}p`);
      return {
        stream: fs.createReadStream(outTmp),
        filename: `${baseName}_${labelTag}.mp4`,
        mimeType: 'video/mp4',
        contentLength: stat.size,
        isOriginal: true,
        requiresCleanup: cleanup,
      };
    } catch (err) {
      await cleanup();
      if (err instanceof AppError) throw err;
      throw new AppError('Failed to process YouTube stream-copy muxing.', {
        statusCode: 500,
        code: 'INTERNAL_ERROR',
      });
    }
  }

  private pipeToFile(stream: NodeJS.ReadableStream, dest: string, maxBytes: number): Promise<void> {
    return new Promise((resolve, reject) => {
      let bytes = 0;
      const out = fs.createWriteStream(dest);
      stream.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          out.destroy();
          reject(
            new AppError(`File exceeds maximum size limit of ${env.MAX_DOWNLOAD_SIZE_MB}MB.`, {
              statusCode: 413,
              code: 'FILE_TOO_LARGE',
            })
          );
        }
      });
      stream.on('error', (err) => {
        out.destroy();
        reject(err);
      });
      out.on('error', reject);
      out.on('finish', resolve);
      stream.pipe(out);
    });
  }
}
