import { Readable } from 'node:stream';
import { env } from '../../config/env.js';
import { detectPlatform } from '../../core/platform-detector.js';
import { resolveSafeRedirects, assertPublicDnsResolution } from '../../core/url-validator.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import {
  DownloadOptions,
  DownloadResult,
  VideoFormat,
  VideoMetadata,
} from '../../types/video.types.js';

interface TikTokOEmbedResponse {
  title?: string;
  author_name?: string;
  author_unique_id?: string;
  author_url?: string;
  thumbnail_url?: string;
}

interface TikTokProviderApiResponse {
  code?: number;
  msg?: string;
  data?: {
    id?: string;
    title?: string;
    duration?: number;
    cover?: string;
    origin_cover?: string;
    play?: string;
    hdplay?: string;
    wmplay?: string;
    music?: string;
    size?: number;
    hd_size?: number;
    wm_size?: number;
    author?: {
      unique_id?: string;
      nickname?: string;
      avatar?: string;
    };
  };
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'tiktok_video';
}

export class TikTokService {
  async resolveCanonicalUrl(rawUrl: string): Promise<{ resolvedUrl: string; videoId: string }> {
    const detection = detectPlatform(rawUrl);
    if (detection.platform !== 'tiktok') {
      throw new AppError('URL is not a valid TikTok link.', {
        statusCode: 400,
        code: 'INVALID_URL',
      });
    }

    if (!detection.isShortLink) {
      return { resolvedUrl: detection.normalizedUrl, videoId: detection.videoId };
    }

    const resolvedUrl = await resolveSafeRedirects(detection.normalizedUrl);
    const resolvedDetection = detectPlatform(resolvedUrl);
    return {
      resolvedUrl: resolvedDetection.normalizedUrl,
      videoId: resolvedDetection.videoId,
    };
  }

  private async fetchOEmbed(url: string): Promise<TikTokOEmbedResponse | null> {
    const endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(endpoint, { signal: controller.signal });
      if (res.status === 404) {
        throw new AppError('This TikTok video was not found, is private, or has been deleted.', {
          statusCode: 404,
          code: 'VIDEO_NOT_FOUND',
        });
      }
      if (!res.ok) return null;
      return (await res.json()) as TikTokOEmbedResponse;
    } catch (err) {
      if (err instanceof AppError) throw err;
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchFromAuthorizedProvider(url: string): Promise<TikTokProviderApiResponse['data'] | null> {
    if (!env.TIKTOK_PROVIDER_API_URL) {
      return null;
    }

    const providerUrl = new URL(env.TIKTOK_PROVIDER_API_URL);
    await assertPublicDnsResolution(providerUrl.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.REQUEST_TIMEOUT_MS);

    try {
      const isRapidApi = providerUrl.hostname.toLowerCase().includes('rapidapi.com');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (env.TIKTOK_PROVIDER_API_KEY) {
        if (isRapidApi) {
          headers['X-RapidAPI-Key'] = env.TIKTOK_PROVIDER_API_KEY;
          headers['X-RapidAPI-Host'] = providerUrl.hostname;
        } else {
          headers['Authorization'] = `Bearer ${env.TIKTOK_PROVIDER_API_KEY}`;
        }
      }

      const target = `${providerUrl.toString().replace(/\/+$/, '')}?url=${encodeURIComponent(url)}&hd=1`;
      const res = await fetch(target, { method: 'GET', headers, signal: controller.signal });

      if (!res.ok) {
        throw new AppError(`TikTok provider returned HTTP ${res.status}.`, {
          statusCode: 502,
          code: 'PROVIDER_ERROR',
          retryable: true,
        });
      }

      const body = (await res.json()) as TikTokProviderApiResponse;
      if (body.code !== undefined && body.code !== 0) {
        const msg = (body.msg || '').toLowerCase();
        if (msg.includes('private')) {
          throw new AppError('This TikTok video is private.', { statusCode: 403, code: 'VIDEO_PRIVATE' });
        }
        if (msg.includes('not found') || msg.includes('deleted')) {
          throw new AppError('This TikTok video is unavailable or deleted.', {
            statusCode: 404,
            code: 'VIDEO_DELETED',
          });
        }
        throw new AppError(body.msg || 'TikTok provider could not extract this video.', {
          statusCode: 502,
          code: 'PROVIDER_ERROR',
        });
      }

      return body.data ?? null;
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.warn('TikTok provider request failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      throw new AppError('Failed to reach configured TikTok extraction provider.', {
        statusCode: 502,
        code: 'PROVIDER_ERROR',
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async getMetadata(rawUrl: string): Promise<VideoMetadata> {
    const { resolvedUrl, videoId } = await this.resolveCanonicalUrl(rawUrl);

    const [oembed, providerData] = await Promise.all([
      this.fetchOEmbed(resolvedUrl),
      this.fetchFromAuthorizedProvider(resolvedUrl),
    ]);

    const formats: VideoFormat[] = [];

    if (providerData?.hdplay) {
      formats.push({
        formatId: 'tt-original',
        label: 'Original Quality MP4 (No Watermark)',
        format: 'mp4',
        quality: 'original',
        resolution: 'Original',
        fileSizeBytes: providerData.hd_size,
        hasVideo: true,
        hasAudio: true,
        hasWatermark: false,
        isOriginal: true,
        isBestAvailable: true,
        requiresTranscoding: false,
        mimeType: 'video/mp4',
        sourceUrl: providerData.hdplay,
      });
    }

    if (providerData?.play) {
      formats.push({
        formatId: 'tt-nowm',
        label: 'MP4 Without Watermark',
        format: 'mp4',
        quality: 'best',
        resolution: 'HD',
        fileSizeBytes: providerData.size,
        hasVideo: true,
        hasAudio: true,
        hasWatermark: false,
        isOriginal: false,
        isBestAvailable: !providerData.hdplay,
        requiresTranscoding: false,
        mimeType: 'video/mp4',
        sourceUrl: providerData.play,
      });
    }

    if (providerData?.wmplay) {
      formats.push({
        formatId: 'tt-wm',
        label: 'MP4 With Watermark',
        format: 'mp4',
        quality: '720p',
        resolution: '720p',
        fileSizeBytes: providerData.wm_size,
        hasVideo: true,
        hasAudio: true,
        hasWatermark: true,
        isOriginal: false,
        isBestAvailable: false,
        requiresTranscoding: false,
        mimeType: 'video/mp4',
        sourceUrl: providerData.wmplay,
      });
    }

    if (providerData?.music) {
      formats.push({
        formatId: 'tt-mp3',
        label: 'Audio MP3',
        format: 'mp3',
        quality: 'audio',
        hasVideo: false,
        hasAudio: true,
        hasWatermark: false,
        isOriginal: false,
        isBestAvailable: false,
        requiresTranscoding: false,
        mimeType: 'audio/mpeg',
        sourceUrl: providerData.music,
      });
    }

    const title = providerData?.title || oembed?.title || `TikTok Video ${videoId}`;
    const creatorName =
      providerData?.author?.nickname || oembed?.author_name || 'TikTok Creator';
    const username =
      providerData?.author?.unique_id || oembed?.author_unique_id;

    return {
      platform: 'tiktok',
      videoId: providerData?.id || videoId,
      originalUrl: rawUrl,
      resolvedUrl,
      title,
      description: title,
      thumbnailUrl: providerData?.origin_cover || providerData?.cover || oembed?.thumbnail_url,
      durationSeconds: providerData?.duration,
      creator: {
        name: creatorName,
        username: username ? `@${username.replace(/^@/, '')}` : undefined,
        channelUrl: oembed?.author_url,
        avatarUrl: providerData?.author?.avatar,
      },
      // Strip internal sourceUrl from client-facing metadata
      formats: formats.map(({ sourceUrl: _s, ...pub }) => pub),
      originalAvailable: formats.some((f) => f.isOriginal),
      noWatermarkAvailable: formats.some((f) => f.hasVideo && f.hasWatermark === false),
      analyzedAt: new Date().toISOString(),
    };
  }

  async download(rawUrl: string, options: DownloadOptions): Promise<DownloadResult> {
    if (!env.TIKTOK_PROVIDER_API_URL) {
      throw new AppError(
        'TikTok media download requires an authorized provider endpoint configured via TIKTOK_PROVIDER_API_URL.',
        {
          statusCode: 501,
          code: 'PROVIDER_NOT_CONFIGURED',
          details: { requiredEnv: ['TIKTOK_PROVIDER_API_URL', 'TIKTOK_PROVIDER_API_KEY'] },
        }
      );
    }

    const { resolvedUrl, videoId } = await this.resolveCanonicalUrl(rawUrl);
    const providerData = await this.fetchFromAuthorizedProvider(resolvedUrl);

    if (!providerData) {
      throw new AppError('No media streams returned for this TikTok video.', {
        statusCode: 404,
        code: 'VIDEO_NOT_FOUND',
      });
    }

    let mediaUrl: string | undefined;
    let ext = 'mp4';
    let mimeType = 'video/mp4';
    let isOriginal = false;

    if (options.format === 'mp3' || options.formatId === 'tt-mp3') {
      mediaUrl = providerData.music;
      ext = 'mp3';
      mimeType = 'audio/mpeg';
    } else if (options.formatId === 'tt-wm') {
      mediaUrl = providerData.wmplay;
    } else if (options.formatId === 'tt-nowm') {
      mediaUrl = providerData.play || providerData.hdplay;
    } else if (options.quality === 'original' || options.formatId === 'tt-original') {
      mediaUrl = providerData.hdplay || providerData.play;
      isOriginal = Boolean(providerData.hdplay);
    } else {
      mediaUrl = providerData.hdplay || providerData.play || providerData.wmplay;
      isOriginal = Boolean(providerData.hdplay);
    }

    if (!mediaUrl) {
      throw new AppError('Requested format is not available for this TikTok video.', {
        statusCode: 404,
        code: 'FORMAT_UNAVAILABLE',
      });
    }

    const parsedMedia = new URL(mediaUrl);
    await assertPublicDnsResolution(parsedMedia.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.DOWNLOAD_TIMEOUT_MS);

    try {
      const response = await fetch(parsedMedia.toString(), { signal: controller.signal });
      if (response.status === 403 || response.status === 410) {
        throw new AppError('The media download link has expired. Please analyze the video again.', {
          statusCode: 410,
          code: 'EXPIRED_URL',
          retryable: true,
        });
      }
      if (!response.ok || !response.body) {
        throw new AppError('Failed to stream TikTok media file.', {
          statusCode: 502,
          code: 'PROVIDER_ERROR',
          retryable: true,
        });
      }

      const contentLengthHeader = response.headers.get('content-length');
      const contentLength = contentLengthHeader ? Number(contentLengthHeader) : undefined;
      const maxBytes = env.MAX_DOWNLOAD_SIZE_MB * 1024 * 1024;
      if (contentLength && contentLength > maxBytes) {
        await response.body.cancel().catch(() => undefined);
        throw new AppError(`File exceeds maximum size limit of ${env.MAX_DOWNLOAD_SIZE_MB}MB.`, {
          statusCode: 413,
          code: 'FILE_TOO_LARGE',
        });
      }

      const baseName = sanitizeFilename(providerData.title || `tiktok_${videoId}`);
      const nodeStream = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);

      return {
        stream: nodeStream,
        filename: `${baseName}.${ext}`,
        mimeType,
        contentLength,
        isOriginal,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('Failed to download TikTok media.', {
        statusCode: 502,
        code: 'PROVIDER_ERROR',
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
