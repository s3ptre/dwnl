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

export class RedditProvider implements VideoProvider {
  readonly platform = 'reddit' as const;

  getCapability(): PlatformCapability {
    const configured = Boolean(env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET);
    return {
      platform: 'reddit',
      displayName: 'Reddit',
      enabled: configured,
      configured,
      supportedDomains: ['reddit.com', 'www.reddit.com', 'old.reddit.com', 'v.redd.it', 'redd.it'],
      notes: configured
        ? 'Reddit OAuth credentials configured.'
        : 'Requires authorized Reddit API credentials (REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET).',
      requiredEnvVars: ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET'],
    };
  }

  canHandle(url: string): boolean {
    try {
      return detectPlatform(url).platform === 'reddit';
    } catch {
      return false;
    }
  }

  private assertConfigured(): void {
    if (!env.REDDIT_CLIENT_ID || !env.REDDIT_CLIENT_SECRET) {
      throw new AppError(
        'Reddit integration is not configured. Set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET.',
        {
          statusCode: 501,
          code: 'PROVIDER_NOT_CONFIGURED',
          details: { requiredEnv: ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET'] },
        }
      );
    }
  }

  async getMetadata(_url: string): Promise<VideoMetadata> {
    this.assertConfigured();
    throw new AppError('Reddit OAuth metadata lookup is not yet activated.', {
      statusCode: 501,
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  }

  async getAvailableFormats(url: string): Promise<VideoFormat[]> {
    const meta = await this.getMetadata(url);
    return meta.formats;
  }

  async download(_url: string, _options: DownloadOptions): Promise<DownloadResult> {
    this.assertConfigured();
    throw new AppError('Reddit download requires authorized OAuth credentials.', {
      statusCode: 501,
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  }
}
