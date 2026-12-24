import { VideoProvider } from './provider.interface.js';
import { detectPlatform } from './platform-detector.js';
import { PlatformCapability, SupportedPlatform } from '../types/video.types.js';
import { AppError } from '../utils/errors.js';
import { YouTubeProvider } from '../providers/youtube/youtube.provider.js';
import { TikTokProvider } from '../providers/tiktok/tiktok.provider.js';
import { InstagramProvider } from '../providers/instagram/instagram.provider.js';
import { FacebookProvider } from '../providers/facebook/facebook.provider.js';
import { TwitterProvider } from '../providers/twitter/twitter.provider.js';
import { RedditProvider } from '../providers/reddit/reddit.provider.js';

export class ProviderRegistry {
  private readonly providers = new Map<SupportedPlatform, VideoProvider>();

  constructor() {
    this.register(new YouTubeProvider());
    this.register(new TikTokProvider());
    this.register(new InstagramProvider());
    this.register(new FacebookProvider());
    this.register(new TwitterProvider());
    this.register(new RedditProvider());
  }

  register(provider: VideoProvider): void {
    this.providers.set(provider.platform, provider);
  }

  getProviderForUrl(url: string): VideoProvider {
    const detection = detectPlatform(url);
    const provider = this.providers.get(detection.platform);
    if (!provider) {
      throw new AppError(`Platform "${detection.platform}" is not registered.`, {
        statusCode: 400,
        code: 'UNSUPPORTED_PLATFORM',
      });
    }
    return provider;
  }

  getProviderByPlatform(platform: SupportedPlatform): VideoProvider {
    const provider = this.providers.get(platform);
    if (!provider) {
      throw new AppError(`Platform "${platform}" is not supported.`, {
        statusCode: 400,
        code: 'UNSUPPORTED_PLATFORM',
      });
    }
    return provider;
  }

  listCapabilities(): PlatformCapability[] {
    return Array.from(this.providers.values()).map((p) => p.getCapability());
  }
}

export const providerRegistry = new ProviderRegistry();
