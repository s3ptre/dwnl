'use client';

import React from 'react';
import { History, Trash2, ArrowUpRight } from 'lucide-react';
import { DownloadHistoryItem } from '@/types/video';
import { PlatformIcon } from './PlatformIcon';

interface HistoryListProps {
  items: DownloadHistoryItem[];
  onSelectUrl: (url: string) => void;
  onClear: () => void;
}

export function HistoryList({ items, onSelectUrl, onClear }: HistoryListProps) {
  return (
    <section className="mt-12">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-zinc-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Recent Downloads
          </h2>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear history
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 p-8 text-center">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            No downloads yet. Paste a YouTube or TikTok link above to get started.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectUrl(item.url)}
              className="group flex items-center gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 text-left transition-all cursor-pointer"
            >
              <div className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 shrink-0">
                <PlatformIcon platform={item.platform} className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {item.title}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {item.creator} • {item.formatLabel}
                </p>
              </div>
              <ArrowUpRight className="w-4 h-4 text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-200 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
