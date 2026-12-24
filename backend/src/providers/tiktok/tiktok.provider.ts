import { env } from '../../config/env.js';
import { detectPlatform } from '../../core/platform-detector.js';
import { VideoProvider } from '../../core/provider.interface.js';
import {
  DownloadOptions,
  DownloadResult,
  PlatformCapability,
  VideoFormat,
  VideoMetadata,
} from '../../types/video.types.js';
import { TikTokService } from './tiktok.service.js';

export class TikTokProvider implements VideoProvider {
  readonly platform = 'tiktok' as const;
  private readonly service = new TikTokService();

  getCapability(): PlatformCapability {
    return {
      platform: 'tiktok',
      displayName: 'TikTok',
      enabled: env.TIKTOK_ENABLED,
      configured: Boolean(env.TIKTOK_PROVIDER_API_URL),
      supportedDomains: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
      notes: env.TIKTOK_PROVIDER_API_URL
        ? 'Authorized TikTok provider configured. Supports metadata and media streams.'
        : 'Public oEmbed metadata enabled. Set TIKTOK_PROVIDER_API_URL for authorized media downloads.',
      requiredEnvVars: ['TIKTOK_PROVIDER_API_URL', 'TIKTOK_PROVIDER_API_KEY'],
    };
  }

  canHandle(url: string): boolean {
    try {
      return detectPlatform(url).platform === 'tiktok';
    } catch {
      return false;
    }
  }

  async getMetadata(url: string): Promise<VideoMetadata> {
    return this.service.getMetadata(url);
  }

  async getAvailableFormats(url: string): Promise<VideoFormat[]> {
    const meta = await this.getMetadata(url);
    return meta.formats;
  }

  async download(url: string, options: DownloadOptions): Promise<DownloadResult> {
    return this.service.download(url, options);
  }
}
