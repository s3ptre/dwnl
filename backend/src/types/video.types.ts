export type SupportedPlatform =
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'twitter'
  | 'reddit';

export type MediaFormatType = 'mp4' | 'webm' | 'mp3' | 'm4a';

export type QualityTier =
  | 'original'
  | 'best'
  | '2160p'
  | '1440p'
  | '1080p'
  | '720p'
  | '480p'
  | '360p'
  | 'audio';

export interface PlatformDetectionResult {
  platform: SupportedPlatform;
  videoId: string;
  normalizedUrl: string;
  isShortLink: boolean;
}

export interface VideoCreator {
  name: string;
  username?: string;
  channelUrl?: string;
  avatarUrl?: string;
}

export interface VideoFormat {
  formatId: string;
  label: string;
  format: MediaFormatType;
  container?: string;
  quality: QualityTier | string;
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
  /** Internal source URL or provider token — never exposed directly if proxied */
  sourceUrl?: string;
}

export interface QualityVerificationReport {
  verified: boolean;
  reencoded: boolean;
  isOriginalPreserved: boolean;
  container?: string;
  videoCodec?: string;
  audioCodec?: string;
  resolution?: string;
  fps?: number;
  bitrate?: number;
  fileSizeBytes?: number;
  warnings: string[];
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

export interface DownloadOptions {
  format?: MediaFormatType;
  quality?: string;
  formatId?: string;
  range?: string;
}

export interface DownloadResult {
  stream: NodeJS.ReadableStream;
  filename: string;
  mimeType: string;
  contentLength?: number;
  statusCode?: number;
  contentRange?: string;
  acceptRanges?: string;
  isOriginal: boolean;
  requiresCleanup?: () => Promise<void>;
  abortUpstream?: () => void;
}

export interface JobStatus {
  jobId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  platform?: SupportedPlatform;
  videoId?: string;
  filename?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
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
