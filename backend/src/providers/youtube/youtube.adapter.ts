import { Readable } from 'node:stream';
import { env } from '../../config/env.js';
import { assertPublicDnsResolution } from '../../core/url-validator.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { DownloadOptions, DownloadResult } from '../../types/video.types.js';

export interface YouTubeProviderAdapterConfig {
  apiUrl?: string;
  apiKey?: string;
}

interface RapidApiMediaItem {
  url?: string;
  quality?: string;
  extension?: string;
  mimeType?: string;
  hasAudio?: boolean;
  size?: number;
}

interface RapidApiVideoDetailsResponse {
  status?: boolean;
  errorId?: string;
  title?: string;
  videos?: { items?: RapidApiMediaItem[] };
  audios?: { items?: RapidApiMediaItem[] };
  url?: string;
  download_url?: string;
}

/**
 * Modular adapter for an authorized, documented YouTube media delivery provider.
 * Supports both direct-stream providers and RapidAPI JSON media providers
 * (e.g. youtube-media-downloader.p.rapidapi.com), forwarding HTTP Range requests
 * and streaming without buffering the full file into RAM.
 */
export class YouTubeProviderAdapter {
  private readonly apiUrl?: string;
  private readonly apiKey?: string;

  constructor(config: YouTubeProviderAdapterConfig = {}) {
    this.apiUrl = config.apiUrl ?? env.YOUTUBE_PROVIDER_API_URL;
    this.apiKey = config.apiKey ?? env.YOUTUBE_PROVIDER_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiUrl && this.apiUrl.trim().length > 0);
  }

  validateStartupConfig(): { configured: boolean; mode: string; warning?: string } {
    if (this.isConfigured()) {
      try {
        new URL(this.apiUrl!);
      } catch {
        return {
          configured: false,
          mode: 'invalid_provider_url',
          warning: 'YOUTUBE_PROVIDER_API_URL is set but is not a valid URL.',
        };
      }
      return {
        configured: true,
        mode: 'authorized_provider_api',
      };
    }

    if (env.YOUTUBE_PO_TOKEN && env.YOUTUBE_VISITOR_DATA) {
      return {
        configured: true,
        mode: 'innertube_potoken',
      };
    }

    return {
      configured: false,
      mode: 'metadata_and_small_streams_only',
      warning:
        'YOUTUBE_PROVIDER_API_URL / YOUTUBE_PROVIDER_API_KEY (or YOUTUBE_PO_TOKEN + YOUTUBE_VISITOR_DATA) are not configured. YouTube downloads >1MB will require configuration.',
    };
  }

  private pickRapidApiMediaUrl(
    payload: RapidApiVideoDetailsResponse,
    options: DownloadOptions
  ): { mediaUrl: string; mimeType: string; ext: string } | null {
    if (payload.url) {
      return { mediaUrl: payload.url, mimeType: 'video/mp4', ext: 'mp4' };
    }
    if (payload.download_url) {
      return { mediaUrl: payload.download_url, mimeType: 'video/mp4', ext: 'mp4' };
    }

    if (options.format === 'mp3' || options.format === 'm4a') {
      const audio = payload.audios?.items?.find((a) => Boolean(a.url));
      if (audio?.url) {
        const ext = audio.extension || 'm4a';
        return {
          mediaUrl: audio.url,
          mimeType: audio.mimeType || (ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4'),
          ext,
        };
      }
    }

    const videos = (payload.videos?.items ?? []).filter((v) => Boolean(v.url));
    if (videos.length === 0) return null;

    // Prefer muxed (hasAudio !== false) MP4 matching requested quality, else highest available
    const withAudio = videos.filter((v) => v.hasAudio !== false && (v.extension === 'mp4' || !v.extension));
    const pool = withAudio.length > 0 ? withAudio : videos;

    const matched =
      options.quality && options.quality !== 'original' && options.quality !== 'best'
        ? pool.find((v) => v.quality?.toLowerCase().includes(options.quality!.toLowerCase()))
        : undefined;

    const chosen = matched ?? pool[0];
    if (!chosen.url) return null;

    return {
      mediaUrl: chosen.url,
      mimeType: chosen.mimeType?.split(';')[0] || 'video/mp4',
      ext: chosen.extension || 'mp4',
    };
  }

  async streamFromProvider(
    normalizedUrl: string,
    videoId: string,
    options: DownloadOptions
  ): Promise<DownloadResult> {
    if (!this.isConfigured()) {
      throw new AppError(
        'YouTube provider credentials are not configured. Set YOUTUBE_PROVIDER_API_URL and YOUTUBE_PROVIDER_API_KEY in backend/.env.',
        {
          statusCode: 501,
          code: 'PROVIDER_NOT_CONFIGURED',
          details: { requiredEnv: ['YOUTUBE_PROVIDER_API_URL', 'YOUTUBE_PROVIDER_API_KEY'] },
        }
      );
    }

    const providerUrl = new URL(this.apiUrl!);
    if (env.NODE_ENV !== 'test') {
      await assertPublicDnsResolution(providerUrl.hostname);
    }

    const isRapidApi = providerUrl.hostname.toLowerCase().includes('rapidapi.com');
    const target = isRapidApi
      ? `${providerUrl.toString().replace(/\/+$/, '')}?videoId=${encodeURIComponent(videoId)}`
      : `${providerUrl.toString().replace(/\/+$/, '')}?url=${encodeURIComponent(normalizedUrl)}&format=${encodeURIComponent(options.format || 'mp4')}&quality=${encodeURIComponent(options.quality || 'original')}`;

    const headers: Record<string, string> = {
      Accept: '*/*',
    };
    if (this.apiKey) {
      if (isRapidApi) {
        headers['X-RapidAPI-Key'] = this.apiKey;
        headers['X-RapidAPI-Host'] = providerUrl.hostname;
      } else {
        headers['Authorization'] = `Bearer ${this.apiKey}`;
      }
    }
    if (options.range && !isRapidApi) {
      headers['Range'] = options.range;
    }

    logger.info('YouTube provider adapter selected', {
      provider: isRapidApi ? 'youtube-rapidapi-adapter' : 'youtube-authorized-adapter',
      authConfigured: Boolean(this.apiKey),
      rangeRequested: Boolean(options.range),
      videoId,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.DOWNLOAD_TIMEOUT_MS);

    try {
      const res = await fetch(target, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (res.status === 401 || res.status === 403) {
        await res.body?.cancel().catch(() => undefined);
        logger.warn('YouTube provider authentication failed', {
          status: res.status,
          videoId,
        });
        throw new AppError(
          `Authorized YouTube provider rejected credentials (HTTP ${res.status}). Check YOUTUBE_PROVIDER_API_KEY.`,
          {
            statusCode: 502,
            code: 'PROVIDER_ERROR',
            retryable: false,
          }
        );
      }

      if (res.status === 404) {
        await res.body?.cancel().catch(() => undefined);
        throw new AppError('Video not found on authorized YouTube provider.', {
          statusCode: 404,
          code: 'VIDEO_NOT_FOUND',
        });
      }

      if (!res.ok || !res.body) {
        await res.body?.cancel().catch(() => undefined);
        throw new AppError(`Authorized YouTube provider returned HTTP ${res.status}.`, {
          statusCode: 502,
          code: 'PROVIDER_ERROR',
          retryable: true,
        });
      }

      const contentType = res.headers.get('content-type') || '';

      // If provider returned JSON metadata + stream URLs (e.g. RapidAPI), resolve & stream media URL
      if (contentType.includes('application/json')) {
        const json = (await res.json()) as RapidApiVideoDetailsResponse;
        const picked = this.pickRapidApiMediaUrl(json, options);
        if (!picked) {
          throw new AppError(
            'Authorized provider did not return a downloadable stream URL for this video.',
            { statusCode: 404, code: 'FORMAT_UNAVAILABLE' }
          );
        }

        const mediaUrlObj = new URL(picked.mediaUrl);
        if (env.NODE_ENV !== 'test') {
          await assertPublicDnsResolution(mediaUrlObj.hostname);
        }

        const mediaHeaders: Record<string, string> = {};
        if (options.range) {
          mediaHeaders['Range'] = options.range;
        }

        const mediaRes = await fetch(mediaUrlObj.toString(), {
          method: 'GET',
          headers: mediaHeaders,
          signal: controller.signal,
        });

        if (!mediaRes.ok || !mediaRes.body) {
          await mediaRes.body?.cancel().catch(() => undefined);
          throw new AppError(`Upstream media URL returned HTTP ${mediaRes.status}.`, {
            statusCode: 502,
            code: 'PROVIDER_ERROR',
            retryable: true,
          });
        }

        const lenHeader = mediaRes.headers.get('content-length');
        const contentLength = lenHeader ? Number(lenHeader) : undefined;
        const contentRange = mediaRes.headers.get('content-range') ?? undefined;
        const acceptRanges =
          mediaRes.headers.get('accept-ranges') ?? (contentRange ? 'bytes' : undefined);

        const stream = Readable.fromWeb(
          mediaRes.body as import('node:stream/web').ReadableStream
        );

        return {
          stream,
          filename: `${videoId}.${picked.ext}`,
          mimeType: mediaRes.headers.get('content-type') || picked.mimeType,
          contentLength,
          statusCode: mediaRes.status === 206 ? 206 : 200,
          contentRange,
          acceptRanges,
          isOriginal: true,
          abortUpstream: () => {
            controller.abort();
            if (!stream.destroyed) stream.destroy();
          },
        };
      }

      // Direct binary stream from provider
      const contentLengthHeader = res.headers.get('content-length');
      const contentLength = contentLengthHeader ? Number(contentLengthHeader) : undefined;
      const contentRange = res.headers.get('content-range') ?? undefined;
      const acceptRanges = res.headers.get('accept-ranges') ?? (contentRange ? 'bytes' : undefined);
      const mimeType = contentType || 'video/mp4';

      logger.info('YouTube provider stream ready', {
        videoId,
        status: res.status,
        contentLength,
        rangeSupported: Boolean(acceptRanges || contentRange),
      });

      const stream = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream);
      const abortUpstream = () => {
        controller.abort();
        if (!stream.destroyed) {
          stream.destroy();
        }
      };

      return {
        stream,
        filename: `${videoId}.${options.format || 'mp4'}`,
        mimeType,
        contentLength,
        statusCode: res.status === 206 ? 206 : 200,
        contentRange,
        acceptRanges,
        isOriginal: true,
        abortUpstream,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if ((err as Error).name === 'AbortError') {
        throw new AppError('YouTube provider request timed out or was aborted.', {
          statusCode: 504,
          code: 'TIMEOUT',
          retryable: true,
        });
      }
      logger.error('YouTube provider stream error', {
        videoId,
        error: err instanceof Error ? err.message : String(err),
      });
      throw new AppError('Failed to connect to authorized YouTube provider.', {
        statusCode: 502,
        code: 'PROVIDER_ERROR',
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
