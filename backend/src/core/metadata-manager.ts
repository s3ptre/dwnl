import { VideoMetadata } from '../types/video.types.js';
import { detectPlatform } from './platform-detector.js';
import { providerRegistry } from './provider-registry.js';

interface CacheEntry {
  metadata: VideoMetadata;
  expiresAt: number;
}

export class MetadataManager {
  private readonly urlCache = new Map<string, CacheEntry>();
  private readonly videoIdIndex = new Map<string, string>();
  private readonly ttlMs = 5 * 60 * 1000;

  async analyze(rawUrl: string): Promise<VideoMetadata> {
    const detection = detectPlatform(rawUrl);
    const cacheKey = `${detection.platform}:${detection.videoId}`;
    const existing = this.urlCache.get(cacheKey);

    if (existing && existing.expiresAt > Date.now()) {
      return existing.metadata;
    }

    const provider = providerRegistry.getProviderForUrl(rawUrl);
    const metadata = await provider.getMetadata(rawUrl);

    this.urlCache.set(cacheKey, {
      metadata,
      expiresAt: Date.now() + this.ttlMs,
    });
    this.videoIdIndex.set(metadata.videoId, metadata.resolvedUrl || metadata.originalUrl);

    return metadata;
  }

  resolveUrlByVideoId(videoId: string): string | undefined {
    return this.videoIdIndex.get(videoId);
  }
}

export const metadataManager = new MetadataManager();
