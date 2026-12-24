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

export class InstagramProvider implements VideoProvider {
  readonly platform = 'instagram' as const;

  getCapability(): PlatformCapability {
    const configured = Boolean(env.INSTAGRAM_ACCESS_TOKEN);
    return {
      platform: 'instagram',
      displayName: 'Instagram',
      enabled: configured,
      configured,
      supportedDomains: ['instagram.com', 'www.instagram.com', 'm.instagram.com'],
      notes: configured
        ? 'Instagram Graph API token configured.'
        : 'Requires an authorized Instagram Graph API token (INSTAGRAM_ACCESS_TOKEN).',
      requiredEnvVars: ['INSTAGRAM_ACCESS_TOKEN'],
    };
  }

  canHandle(url: string): boolean {
    try {
      return detectPlatform(url).platform === 'instagram';
    } catch {
      return false;
    }
  }

  private assertConfigured(): void {
    if (!env.INSTAGRAM_ACCESS_TOKEN) {
      throw new AppError(
        'Instagram integration is not configured. Set INSTAGRAM_ACCESS_TOKEN with an authorized Graph API token.',
        {
          statusCode: 501,
          code: 'PROVIDER_NOT_CONFIGURED',
          details: { requiredEnv: ['INSTAGRAM_ACCESS_TOKEN'] },
        }
      );
    }
  }

  async getMetadata(_url: string): Promise<VideoMetadata> {
    this.assertConfigured();
    throw new AppError(
      'Instagram Graph API media lookup requires a Business/Creator account media ID.',
      { statusCode: 501, code: 'PROVIDER_NOT_CONFIGURED' }
    );
  }

  async getAvailableFormats(url: string): Promise<VideoFormat[]> {
    const meta = await this.getMetadata(url);
    return meta.formats;
  }

  async download(_url: string, _options: DownloadOptions): Promise<DownloadResult> {
    this.assertConfigured();
    throw new AppError('Instagram download is not available without an authorized media ID.', {
      statusCode: 501,
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  }
}
