'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Loader2,
  Moon,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { analyzeVideo, ApiError, downloadVideoFile, fetchPlatforms } from '@/lib/api';
import { detectClientPlatform } from '@/lib/platform-detect';
import {
  DownloadHistoryItem,
  PlatformCapability,
  VideoFormat,
  VideoMetadata,
} from '@/types/video';
import { PlatformIcon } from '@/components/PlatformIcon';
import { VideoResultCard } from '@/components/VideoResultCard';
import { HistoryList } from '@/components/HistoryList';

const HISTORY_STORAGE_KEY = 'uvd_download_history_v1';

export default function HomePage() {
  const [url, setUrl] = useState('');
  const [darkMode, setDarkMode] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [downloadingFormatId, setDownloadingFormatId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [platforms, setPlatforms] = useState<PlatformCapability[]>([]);
  const [history, setHistory] = useState<DownloadHistoryItem[]>([]);

  const detectedPlatform = useMemo(() => detectClientPlatform(url), [url]);

  useEffect(() => {
    const savedTheme = localStorage.getItem('uvd_theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = savedTheme ? savedTheme === 'dark' : prefersDark;
    setDarkMode(isDark);
    document.documentElement.classList.toggle('dark', isDark);

    try {
      const rawHistory = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (rawHistory) {
        setHistory(JSON.parse(rawHistory) as DownloadHistoryItem[]);
      }
    } catch {
      // ignore corrupted storage
    }

    void fetchPlatforms().then(setPlatforms);
  }, []);

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('uvd_theme', next ? 'dark' : 'light');
  };

  const handlePaste = async () => {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
      }
    } catch {
      setError('Clipboard access was denied. Please paste the URL manually with Ctrl+V.');
    }
  };

  const handleClear = () => {
    setUrl('');
    setError(null);
    setNotice(null);
    setMetadata(null);
  };

  const handleAnalyze = async (e?: React.FormEvent, overrideUrl?: string) => {
    e?.preventDefault();
    const target = (overrideUrl ?? url).trim();
    if (!target) {
      setError('Please paste a supported video URL first.');
      return;
    }

    setAnalyzing(true);
    setError(null);
    setNotice(null);
    setMetadata(null);

    try {
      const data = await analyzeVideo(target);
      setMetadata(data);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the backend service. Ensure the API server is running.');
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDownload = async (format: VideoFormat) => {
    if (!metadata) return;
    setDownloadingFormatId(format.formatId);
    setDownloadProgress(null);
    setError(null);
    setNotice(null);

    try {
      const result = await downloadVideoFile(
        {
          url: metadata.resolvedUrl || metadata.originalUrl,
          videoId: metadata.videoId,
          format,
        },
        setDownloadProgress
      );

      setNotice(
        `Downloaded "${result.filename}"${result.isOriginal ? ' (Original quality preserved)' : ''}.`
      );

      const newItem: DownloadHistoryItem = {
        id: `${metadata.videoId}-${Date.now()}`,
        platform: metadata.platform,
        title: metadata.title,
        creator: metadata.creator.name,
        url: metadata.originalUrl,
        formatLabel: format.label,
        thumbnailUrl: metadata.thumbnailUrl,
        downloadedAt: new Date().toISOString(),
      };
      const updated = [newItem, ...history].slice(0, 8);
      setHistory(updated);
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Download failed unexpectedly. Please try again.');
      }
    } finally {
      setDownloadingFormatId(null);
      setDownloadProgress(null);
    }
  };

  const handleClearHistory = () => {
    setHistory([]);
    localStorage.removeItem(HISTORY_STORAGE_KEY);
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-zinc-200 dark:border-zinc-800/80 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center">
              <Download className="w-4 h-4" />
            </div>
            <span className="font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              MediaVault
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <Shield className="w-3.5 h-3.5 text-emerald-500" />
              Lossless Stream-Copy Engine
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-12 sm:py-16">
        {/* Hero */}
        <div className="text-center max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-5">
            <PlatformIcon platform="youtube" className="w-3.5 h-3.5" />
            <span>YouTube</span>
            <span className="text-zinc-300 dark:text-zinc-700">•</span>
            <PlatformIcon platform="tiktok" className="w-3.5 h-3.5" />
            <span>TikTok</span>
            <span className="text-zinc-300 dark:text-zinc-700">•</span>
            <span>Original Quality</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-zinc-900 dark:text-white">
            Universal Video Downloader
          </h1>
          <p className="mt-3 text-base sm:text-lg text-zinc-600 dark:text-zinc-400">
            Download videos from your favorite platforms in the best available quality.
          </p>
        </div>

        {/* URL Input Form */}
        <form onSubmit={(e) => void handleAnalyze(e)} className="mt-10">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm focus-within:ring-2 focus-within:ring-zinc-900 dark:focus-within:ring-zinc-100 transition-all">
            <div className="flex items-center gap-2.5 flex-1 px-2">
              <div className="shrink-0" title={detectedPlatform || 'Waiting for URL'}>
                <PlatformIcon platform={detectedPlatform} className="w-5 h-5" />
              </div>

              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Paste a YouTube or TikTok video link..."
                aria-label="Video URL"
                className="w-full py-2.5 bg-transparent text-sm sm:text-base text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
              />

              {url ? (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear URL"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePaste}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors shrink-0 cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Paste
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={analyzing}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Download</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Notifications */}
        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mt-5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Loading Skeleton */}
        {analyzing && (
          <div className="mt-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 animate-pulse">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              <div className="md:col-span-5 aspect-video rounded-xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="md:col-span-7 space-y-4">
                <div className="h-6 bg-zinc-200 dark:bg-zinc-800 rounded w-3/4" />
                <div className="h-4 bg-zinc-200 dark:bg-zinc-800 rounded w-1/3" />
                <div className="space-y-2 pt-2">
                  <div className="h-12 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
                  <div className="h-12 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Result Card */}
        {metadata && !analyzing && (
          <VideoResultCard
            metadata={metadata}
            downloadingFormatId={downloadingFormatId}
            downloadProgress={downloadProgress}
            onDownload={(fmt) => void handleDownload(fmt)}
          />
        )}

        {/* Local Download History */}
        <HistoryList
          items={history}
          onSelectUrl={(selected) => {
            setUrl(selected);
            void handleAnalyze(undefined, selected);
          }}
          onClear={handleClearHistory}
        />

        {/* Modular Platform Status */}
        {platforms.length > 0 && (
          <section className="mt-12">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-4">
              Supported Platform Integrations
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {platforms.map((p) => (
                <div
                  key={p.platform}
                  className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <PlatformIcon platform={p.platform} className="w-4 h-4" />
                      <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {p.displayName}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                        p.configured
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      {p.configured ? 'Active' : 'Adapter Ready'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">
                    {p.notes}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800/80 py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
        MediaVault • Built for authorized public media downloads with original quality preservation.
      </footer>
    </div>
  );
}
