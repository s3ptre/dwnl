import { env } from '../../config/env.js';
import { detectPlatform } from '../../core/platform-detector.js';
import { VideoProvider } from '../../core/provider.interface.js';
import { AppError } from '../../utils/errors.js';
import {
  DownloadOptions,
  DownloadResult,
  PlatformCapability,
  VideoFormat,
  VideoMetadata,
} from '../../types/video.types.js';

export class TwitterProvider implements VideoProvider {
  readonly platform = 'twitter' as const;

  getCapability(): PlatformCapability {
    const configured = Boolean(env.TWITTER_BEARER_TOKEN);
    return {
      platform: 'twitter',
      displayName: 'X (Twitter)',
      enabled: configured,
      configured,
      supportedDomains: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
      notes: configured
        ? 'X API v2 bearer token configured.'
        : 'Requires an authorized X API v2 bearer token (TWITTER_BEARER_TOKEN).',
      requiredEnvVars: ['TWITTER_BEARER_TOKEN'],
    };
  }

  canHandle(url: string): boolean {
    try {
      return detectPlatform(url).platform === 'twitter';
    } catch {
      return false;
    }
  }

  private assertConfigured(): void {
    if (!env.TWITTER_BEARER_TOKEN) {
      throw new AppError(
        'X (Twitter) integration is not configured. Set TWITTER_BEARER_TOKEN with an authorized API token.',
        {
          statusCode: 501,
          code: 'PROVIDER_NOT_CONFIGURED',
          details: { requiredEnv: ['TWITTER_BEARER_TOKEN'] },
        }
      );
    }
  }

  async getMetadata(url: string): Promise<VideoMetadata> {
    this.assertConfigured();
    const detection = detectPlatform(url);
    const endpoint = `https://api.x.com/2/tweets/${detection.videoId}?expansions=attachments.media_keys,author_id&media.fields=variants,duration_ms,preview_image_url&user.fields=name,username,profile_image_url`;

    const res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${env.TWITTER_BEARER_TOKEN}` },
    });

    if (!res.ok) {
      throw new AppError(`X API returned HTTP ${res.status}.`, {
        statusCode: 502,
        code: 'PROVIDER_ERROR',
      });
    }

    const payload = (await res.json()) as {
      data?: { id: string; text: string };
      includes?: {
        users?: Array<{ name: string; username: string; profile_image_url?: string }>;
        media?: Array<{
          preview_image_url?: string;
          duration_ms?: number;
          variants?: Array<{ bit_rate?: number; content_type: string; url: string }>;
        }>;
      };
    };

    const user = payload.includes?.users?.[0];
    const media = payload.includes?.media?.[0];
    const mp4Variants = (media?.variants ?? [])
      .filter((v) => v.content_type === 'video/mp4')
      .sort((a, b) => (b.bit_rate ?? 0) - (a.bit_rate ?? 0));

    const formats: VideoFormat[] = mp4Variants.map((v, idx) => ({
      formatId: `x-mp4-${idx}`,
      label: idx === 0 ? 'Original MP4 (Best Bitrate)' : `MP4 (${Math.round((v.bit_rate ?? 0) / 1000)}kbps)`,
      format: 'mp4',
      container: 'mp4',
      quality: idx === 0 ? 'original' : 'best',
      bitrate: v.bit_rate,
      hasVideo: true,
      hasAudio: true,
      hasWatermark: false,
      isOriginal: idx === 0,
      isBestAvailable: idx === 0,
      requiresTranscoding: false,
      mimeType: 'video/mp4',
      sourceUrl: v.url,
    }));

    return {
      platform: 'twitter',
      videoId: detection.videoId,
      originalUrl: url,
      resolvedUrl: detection.normalizedUrl,
      title: payload.data?.text || `X Post ${detection.videoId}`,
      thumbnailUrl: media?.preview_image_url,
      durationSeconds: media?.duration_ms ? Math.round(media.duration_ms / 1000) : undefined,
      creator: {
        name: user?.name || 'X User',
        username: user?.username ? `@${user.username}` : undefined,
        avatarUrl: user?.profile_image_url,
      },
      formats: formats.map(({ sourceUrl: _s, ...pub }) => pub),
      originalAvailable: formats.length > 0,
      noWatermarkAvailable: true,
      analyzedAt: new Date().toISOString(),
    };
  }

  async getAvailableFormats(url: string): Promise<VideoFormat[]> {
    const meta = await this.getMetadata(url);
    return meta.formats;
  }

  async download(_url: string, _options: DownloadOptions): Promise<DownloadResult> {
    this.assertConfigured();
    throw new AppError('Direct X media streaming requires an authorized media variant.', {
      statusCode: 501,
      code: 'FORMAT_UNAVAILABLE',
    });
  }
}
