import {
  DownloadOptions,
  DownloadResult,
  PlatformCapability,
  SupportedPlatform,
  VideoFormat,
  VideoMetadata,
} from '../types/video.types.js';

export interface VideoProvider {
  readonly platform: SupportedPlatform;
  getCapability(): PlatformCapability;
  canHandle(url: string): boolean;
  getMetadata(url: string): Promise<VideoMetadata>;
  getAvailableFormats(url: string): Promise<VideoFormat[]>;
  download(url: string, options: DownloadOptions): Promise<DownloadResult>;
}
