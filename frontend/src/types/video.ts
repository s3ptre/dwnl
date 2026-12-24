export type SupportedPlatform =
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'twitter'
  | 'reddit';

export interface VideoCreator {
  name: string;
  username?: string;
  channelUrl?: string;
  avatarUrl?: string;
}

export interface VideoFormat {
  formatId: string;
  label: string;
  format: 'mp4' | 'webm' | 'mp3' | 'm4a';
  container?: string;
  quality: string;
  resolution?: string;
  fps?: number;
  bitrate?: number;
  videoCodec?: string;
  audioCodec?: string;
  fileSizeBytes?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  hasWatermark?: boolean;
  isOriginal: boolean;
  isBestAvailable: boolean;
  requiresTranscoding: boolean;
  mimeType: string;
}

export interface VideoMetadata {
  platform: SupportedPlatform;
  videoId: string;
  originalUrl: string;
  resolvedUrl: string;
  title: string;
  description?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  creator: VideoCreator;
  formats: VideoFormat[];
  originalAvailable: boolean;
  noWatermarkAvailable: boolean;
  analyzedAt: string;
}

export interface PlatformCapability {
  platform: SupportedPlatform;
  displayName: string;
  enabled: boolean;
  configured: boolean;
  supportedDomains: string[];
  notes: string;
  requiredEnvVars: string[];
}

export interface DownloadHistoryItem {
  id: string;
  platform: SupportedPlatform;
  title: string;
  creator: string;
  url: string;
  formatLabel: string;
  thumbnailUrl?: string;
  downloadedAt: string;
}
