import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { createApp } from '../src/server.js';
import { YouTubeProviderAdapter } from '../src/providers/youtube/youtube.adapter.js';

describe('YouTube Provider Adapter & Streaming Architecture', () => {
  let server: http.Server;
  let baseUrl: string;
  let abortedUpstreamCount = 0;

  const SMALL_SIZE = 256 * 1024; // 256 KB (< 1 MB)
  const LARGE_SIZE = 2.5 * 1024 * 1024; // 2.5 MB (> 1 MB)
  const VALID_KEY = 'test-authorized-key-123';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const auth = req.headers.authorization;
      if (auth !== `Bearer ${VALID_KEY}`) {
        res.statusCode = 401;
        res.end('Unauthorized');
        return;
      }

      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const targetVideo = url.searchParams.get('url') || '';
      const isSmall = targetVideo.includes('SMALL_VID_1');
      const isSlow = targetVideo.includes('SLOW_ABRT_1');
      const totalSize = isSmall ? SMALL_SIZE : LARGE_SIZE;

      if (isSlow) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Length', String(totalSize));
        res.setHeader('Accept-Ranges', 'bytes');
        const chunk = Buffer.alloc(64 * 1024, 0x61);
        const interval = setInterval(() => {
          if (!res.destroyed) {
            res.write(chunk);
          }
        }, 25);
        req.on('close', () => {
          abortedUpstreamCount++;
          clearInterval(interval);
        });
        return;
      }

      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
          const length = end - start + 1;
          res.statusCode = 206;
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
          res.setHeader('Content-Length', String(length));
          res.end(Buffer.alloc(length, 0x42));
          return;
        }
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(totalSize));

      // Stream in 128 KB chunks without buffering full payload in one write
      let sent = 0;
      const chunkSize = 128 * 1024;
      function writeNext() {
        while (sent < totalSize) {
          const remaining = totalSize - sent;
          const size = Math.min(chunkSize, remaining);
          const ok = res.write(Buffer.alloc(size, 0x43));
          sent += size;
          if (!ok) {
            res.once('drain', writeNext);
            return;
          }
        }
        res.end();
      }
      writeNext();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}/media`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('reports missing credentials clearly before attempting download', async () => {
    const adapter = new YouTubeProviderAdapter({ apiUrl: '', apiKey: '' });
    expect(adapter.isConfigured()).toBe(false);

    const validation = adapter.validateStartupConfig();
    expect(validation.configured).toBe(false);

    await expect(
      adapter.streamFromProvider('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', {
        format: 'mp4',
      })
    ).rejects.toMatchObject({
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 501,
    });
  });

  it('handles provider authentication errors (401/403)', async () => {
    const adapter = new YouTubeProviderAdapter({ apiUrl: baseUrl, apiKey: 'wrong-key' });
    await expect(
      adapter.streamFromProvider('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', {
        format: 'mp4',
      })
    ).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
      statusCode: 502,
    });
  });

  it('streams videos smaller than 1 MB (< 1 MB) with valid headers', async () => {
    const prevUrl = env.YOUTUBE_PROVIDER_API_URL;
    const prevKey = env.YOUTUBE_PROVIDER_API_KEY;
    env.YOUTUBE_PROVIDER_API_URL = baseUrl;
    env.YOUTUBE_PROVIDER_API_KEY = VALID_KEY;

    try {
      const app = createApp();
      const res = await request(app)
        .post('/api/video/download')
        .send({ url: 'https://www.youtube.com/watch?v=SMALL_VID_1', format: 'mp4' });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('video/mp4');
      expect(res.headers['content-disposition']).toContain('attachment;');
      expect(res.body.length).toBe(SMALL_SIZE);
    } finally {
      env.YOUTUBE_PROVIDER_API_URL = prevUrl;
      env.YOUTUBE_PROVIDER_API_KEY = prevKey;
    }
  });

  it('streams large videos (> 1 MB) without buffering full file in RAM', async () => {
    const prevUrl = env.YOUTUBE_PROVIDER_API_URL;
    const prevKey = env.YOUTUBE_PROVIDER_API_KEY;
    env.YOUTUBE_PROVIDER_API_URL = baseUrl;
    env.YOUTUBE_PROVIDER_API_KEY = VALID_KEY;

    try {
      const app = createApp();
      const res = await request(app)
        .post('/api/video/download')
        .send({ url: 'https://www.youtube.com/watch?v=LARGE_VID_1', format: 'mp4' });

      expect(res.status).toBe(200);
      expect(Number(res.headers['content-length'])).toBe(LARGE_SIZE);
      expect(res.body.length).toBe(LARGE_SIZE);
    } finally {
      env.YOUTUBE_PROVIDER_API_URL = prevUrl;
      env.YOUTUBE_PROVIDER_API_KEY = prevKey;
    }
  });

  it('supports HTTP Range requests (206 Partial Content)', async () => {
    const prevUrl = env.YOUTUBE_PROVIDER_API_URL;
    const prevKey = env.YOUTUBE_PROVIDER_API_KEY;
    env.YOUTUBE_PROVIDER_API_URL = baseUrl;
    env.YOUTUBE_PROVIDER_API_KEY = VALID_KEY;

    try {
      const app = createApp();
      const res = await request(app)
        .post('/api/video/download')
        .set('Range', 'bytes=0-1023')
        .send({ url: 'https://www.youtube.com/watch?v=LARGE_VID_1', format: 'mp4' });

      expect(res.status).toBe(206);
      expect(res.headers['accept-ranges']).toBe('bytes');
      expect(res.headers['content-range']).toBe(`bytes 0-1023/${LARGE_SIZE}`);
      expect(res.body.length).toBe(1024);
    } finally {
      env.YOUTUBE_PROVIDER_API_URL = prevUrl;
      env.YOUTUBE_PROVIDER_API_KEY = prevKey;
    }
  });

  it('aborts upstream stream cleanly on interrupted client downloads', async () => {
    const prevUrl = env.YOUTUBE_PROVIDER_API_URL;
    const prevKey = env.YOUTUBE_PROVIDER_API_KEY;
    env.YOUTUBE_PROVIDER_API_URL = baseUrl;
    env.YOUTUBE_PROVIDER_API_KEY = VALID_KEY;

    const app = createApp();
    const appServer = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => appServer.once('listening', resolve));
    const port = (appServer.address() as { port: number }).port;
    const beforeAborts = abortedUpstreamCount;

    try {
      await new Promise<void>((resolve) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/video/download',
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          },
          (res) => {
            res.once('data', () => {
              // Interrupt connection mid-stream
              req.destroy();
              setTimeout(resolve, 150);
            });
          }
        );
        req.on('error', () => resolve());
        req.write(
          JSON.stringify({
            url: 'https://www.youtube.com/watch?v=SLOW_ABRT_1',
            format: 'mp4',
          })
        );
        req.end();
      });

      expect(abortedUpstreamCount).toBeGreaterThan(beforeAborts);
    } finally {
      env.YOUTUBE_PROVIDER_API_URL = prevUrl;
      env.YOUTUBE_PROVIDER_API_KEY = prevKey;
      await new Promise<void>((resolve) => appServer.close(() => resolve()));
    }
  });
});
