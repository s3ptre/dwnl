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
import { YouTubeService } from './youtube.service.js';

export class YouTubeProvider implements VideoProvider {
  readonly platform = 'youtube' as const;
  private readonly service = new YouTubeService();

  getCapability(): PlatformCapability {
    return {
      platform: 'youtube',
      displayName: 'YouTube',
      enabled: env.YOUTUBE_ENABLED,
      configured: env.YOUTUBE_ENABLED,
      supportedDomains: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
      notes: 'Supports standard watch URLs, youtu.be short links, and Shorts for public non-DRM videos.',
      requiredEnvVars: [],
    };
  }

  canHandle(url: string): boolean {
    try {
      return detectPlatform(url).platform === 'youtube';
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
