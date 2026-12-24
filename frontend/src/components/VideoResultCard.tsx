'use client';

import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Loader2,
  Music,
  ShieldCheck,
  Sparkles,
  User,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { VideoFormat, VideoMetadata } from '@/types/video';
import { formatBytes, formatDuration } from '@/lib/platform-detect';
import { PlatformIcon } from './PlatformIcon';

interface VideoResultCardProps {
  metadata: VideoMetadata;
  downloadingFormatId: string | null;
  downloadProgress: number | null;
  onDownload: (format: VideoFormat) => void;
}

export function VideoResultCard({
  metadata,
  downloadingFormatId,
  downloadProgress,
  onDownload,
}: VideoResultCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(metadata.resolvedUrl || metadata.originalUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard denial
    }
  };

  return (
    <section
      aria-label="Video analysis result"
      className="mt-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm overflow-hidden transition-all"
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 p-6">
        {/* Thumbnail & preview */}
        <div className="md:col-span-5 flex flex-col gap-3">
          <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-800">
            {metadata.thumbnailUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={metadata.thumbnailUrl}
                alt={metadata.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-zinc-400">
                <Film className="w-10 h-10" />
              </div>
            )}
            <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white/95 dark:bg-zinc-900/95 text-zinc-900 dark:text-zinc-100 shadow-sm border border-zinc-200/70 dark:border-zinc-700">
              <PlatformIcon platform={metadata.platform} className="w-3.5 h-3.5" />
              <span className="capitalize">{metadata.platform}</span>
            </div>
            {metadata.durationSeconds ? (
              <div className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-zinc-950/85 text-white">
                <Clock className="w-3 h-3" />
                {formatDuration(metadata.durationSeconds)}
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="truncate font-mono">ID: {metadata.videoId}</span>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy URL'}
            </button>
          </div>
        </div>

        {/* Metadata & Download Options */}
        <div className="md:col-span-7 flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-50 leading-snug line-clamp-2">
              {metadata.title}
            </h2>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-zinc-600 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <User className="w-4 h-4 text-zinc-400" />
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  {metadata.creator.name}
                </span>
                {metadata.creator.username && (
                  <span className="text-zinc-500">({metadata.creator.username})</span>
                )}
              </span>

              {metadata.originalAvailable && (
                <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <Sparkles className="w-3 h-3" />
                  Original Quality Available
                </span>
              )}

              {metadata.platform === 'tiktok' && metadata.noWatermarkAvailable && (
                <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                  <ShieldCheck className="w-3 h-3" />
                  No Watermark
                </span>
              )}
            </div>

            {metadata.description && (
              <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400 line-clamp-2">
                {metadata.description}
              </p>
            )}
          </div>

          {/* Available Formats */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Available Download Formats ({metadata.formats.length})
              </h3>
            </div>

            {metadata.formats.length === 0 ? (
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium">No direct media streams available</p>
                  <p className="text-xs mt-0.5 opacity-90">
                    Public metadata was retrieved, but this platform or video does not currently expose an authorized downloadable media stream.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {metadata.formats.map((fmt) => {
                  const isDownloading = downloadingFormatId === fmt.formatId;
                  return (
                    <div
                      key={fmt.formatId}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shrink-0">
                          {fmt.hasVideo ? (
                            <Film className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                          ) : (
                            <Music className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-sm text-zinc-900 dark:text-zinc-100">
                              {fmt.label}
                            </span>
                            {fmt.isOriginal && (
                              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                                Original
                              </span>
                            )}
                            {fmt.hasWatermark === true && (
                              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                                With Watermark
                              </span>
                            )}
                            {fmt.requiresTranscoding && (
                              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                Transcoded
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                            <span className="uppercase">{fmt.format}</span>
                            {fmt.resolution && <span>{fmt.resolution}</span>}
                            {fmt.fps && <span>{fmt.fps} fps</span>}
                            {fmt.videoCodec && <span className="font-mono">{fmt.videoCodec}</span>}
                            <span>{formatBytes(fmt.fileSizeBytes)}</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(downloadingFormatId)}
                        onClick={() => onDownload(fmt)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                      >
                        {isDownloading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>
                              {downloadProgress !== null ? `${downloadProgress}%` : 'Streaming...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Download className="w-4 h-4" />
                            <span>Download</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
