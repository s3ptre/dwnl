import { PlatformCapability, VideoFormat, VideoMetadata } from '@/types/video';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:4000';

export class ApiError extends Error {
  code: string;
  retryable: boolean;

  constructor(message: string, code = 'UNKNOWN_ERROR', retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export async function analyzeVideo(url: string): Promise<VideoMetadata> {
  const res = await fetch(`${API_BASE}/api/video/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new ApiError(
      json?.error?.message || 'Failed to analyze video URL.',
      json?.error?.code,
      Boolean(json?.error?.retryable)
    );
  }
  return json.data as VideoMetadata;
}

export async function fetchPlatforms(): Promise<PlatformCapability[]> {
  const res = await fetch(`${API_BASE}/api/platforms`);
  const json = await res.json();
  if (!res.ok || !json.success) {
    return [];
  }
  return json.data as PlatformCapability[];
}

export async function downloadVideoFile(
  params: { url: string; videoId: string; format: VideoFormat },
  onProgress?: (percent: number | null) => void
): Promise<{ filename: string; isOriginal: boolean }> {
  const res = await fetch(`${API_BASE}/api/video/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: params.url,
      videoId: params.videoId,
      format: params.format.format,
      quality: params.format.quality,
      formatId: params.format.formatId,
    }),
  });

  if (!res.ok) {
    let errMsg = 'Download failed.';
    let errCode = 'DOWNLOAD_ERROR';
    try {
      const errJson = await res.json();
      errMsg = errJson?.error?.message || errMsg;
      errCode = errJson?.error?.code || errCode;
    } catch {
      // ignore non-json error
    }
    throw new ApiError(errMsg, errCode, false);
  }

  const totalHeader = res.headers.get('content-length');
  const totalBytes = totalHeader ? Number(totalHeader) : 0;
  const disposition = res.headers.get('content-disposition') || '';
  const isOriginal = res.headers.get('x-quality-original') === 'true';

  const filenameMatch =
    disposition.match(/filename\*=UTF-8''([^;]+)/i) ||
    disposition.match(/filename="([^"]+)"/i);
  const filename = filenameMatch
    ? decodeURIComponent(filenameMatch[1])
    : `video_${params.videoId}.${params.format.format}`;

  if (!res.body) {
    throw new ApiError('Empty response stream from server.', 'STREAM_ERROR');
  }

  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.length;
      if (totalBytes > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((received / totalBytes) * 100)));
      } else if (onProgress) {
        onProgress(null);
      }
    }
  }

  const blob = new Blob(chunks, { type: params.format.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  return { filename, isOriginal };
}
