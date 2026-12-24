import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/server.js';

const app = createApp();

describe('Backend REST API', () => {
  it('GET /api/health returns healthy status and ffmpeg availability', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(typeof res.body.data.ffmpegAvailable).toBe('boolean');
  });

  it('GET /api/platforms lists supported platforms and configuration state', async () => {
    const res = await request(app).get('/api/platforms');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const platforms = res.body.data.map((p: { platform: string }) => p.platform);
    expect(platforms).toEqual(
      expect.arrayContaining(['youtube', 'tiktok', 'instagram', 'facebook', 'twitter', 'reddit'])
    );
  });

  it('POST /api/video/analyze rejects empty, invalid, and SSRF URLs', async () => {
    const emptyRes = await request(app).post('/api/video/analyze').send({});
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.error.code).toBe('VALIDATION_ERROR');

    const ssrfRes = await request(app)
      .post('/api/video/analyze')
      .send({ url: 'http://169.254.169.254/latest/meta-data/' });
    expect(ssrfRes.status).toBe(403);
    expect(ssrfRes.body.error.code).toBe('SSRF_BLOCKED');

    const unsupportedRes = await request(app)
      .post('/api/video/analyze')
      .send({ url: 'https://example.com/some-video' });
    expect(unsupportedRes.status).toBe(400);
    expect(unsupportedRes.body.error.code).toBe('UNSUPPORTED_PLATFORM');
  });

  it('POST /api/video/analyze returns PROVIDER_NOT_CONFIGURED for unconfigured adapters', async () => {
    const res = await request(app)
      .post('/api/video/analyze')
      .send({ url: 'https://www.instagram.com/reel/C8xyz1234/' });
    expect(res.status).toBe(501);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('PROVIDER_NOT_CONFIGURED');
  });

  it('POST /api/video/download validates payload and refuses unconfigured TikTok provider without faking', async () => {
    const badRes = await request(app).post('/api/video/download').send({});
    expect(badRes.status).toBe(400);

    const tiktokRes = await request(app)
      .post('/api/video/download')
      .send({ url: 'https://www.tiktok.com/@scout2015/video/6718335390845095173', format: 'mp4' });
    expect(tiktokRes.status).toBe(501);
    expect(tiktokRes.body.error.code).toBe('PROVIDER_NOT_CONFIGURED');
  });

  it('GET /api/video/status/:jobId returns 404 for unknown job IDs', async () => {
    const res = await request(app).get('/api/video/status/non-existent-job-id');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('VIDEO_NOT_FOUND');
  });
});
