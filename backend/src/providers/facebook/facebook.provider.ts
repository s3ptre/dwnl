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

export class FacebookProvider implements VideoProvider {
  readonly platform = 'facebook' as const;

  getCapability(): PlatformCapability {
    const configured = Boolean(env.FACEBOOK_ACCESS_TOKEN);
    return {
      platform: 'facebook',
      displayName: 'Facebook',
      enabled: configured,
      configured,
      supportedDomains: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'],
      notes: configured
        ? 'Facebook Graph API token configured.'
        : 'Requires an authorized Facebook Graph API token (FACEBOOK_ACCESS_TOKEN).',
      requiredEnvVars: ['FACEBOOK_ACCESS_TOKEN'],
    };
  }

  canHandle(url: string): boolean {
    try {
      return detectPlatform(url).platform === 'facebook';
    } catch {
      return false;
    }
  }

  private assertConfigured(): void {
    if (!env.FACEBOOK_ACCESS_TOKEN) {
      throw new AppError(
        'Facebook integration is not configured. Set FACEBOOK_ACCESS_TOKEN with an authorized Graph API token.',
        {
          statusCode: 501,
          code: 'PROVIDER_NOT_CONFIGURED',
          details: { requiredEnv: ['FACEBOOK_ACCESS_TOKEN'] },
        }
      );
    }
  }

  async getMetadata(_url: string): Promise<VideoMetadata> {
    this.assertConfigured();
    throw new AppError(
      'Facebook Graph API video lookup requires authorized video permissions.',
      { statusCode: 501, code: 'PROVIDER_NOT_CONFIGURED' }
    );
  }

  async getAvailableFormats(url: string): Promise<VideoFormat[]> {
    const meta = await this.getMetadata(url);
    return meta.formats;
  }

  async download(_url: string, _options: DownloadOptions): Promise<DownloadResult> {
    this.assertConfigured();
    throw new AppError('Facebook download requires authorized Graph API permissions.', {
      statusCode: 501,
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  }
}
