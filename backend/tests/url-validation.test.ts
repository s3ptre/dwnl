import { describe, it, expect } from 'vitest';
import { detectPlatform } from '../src/core/platform-detector.js';
import { isPrivateOrReservedIp, validateExternalUrl } from '../src/core/url-validator.js';

describe('URL Validation & Platform Detection', () => {
  it('detects standard YouTube watch URLs', () => {
    const res = detectPlatform('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(res.platform).toBe('youtube');
    expect(res.videoId).toBe('dQw4w9WgXcQ');
    expect(res.isShortLink).toBe(false);
  });

  it('detects youtu.be short URLs and Shorts URLs', () => {
    const shortRes = detectPlatform('https://youtu.be/dQw4w9WgXcQ');
    expect(shortRes.platform).toBe('youtube');
    expect(shortRes.videoId).toBe('dQw4w9WgXcQ');
    expect(shortRes.isShortLink).toBe(true);

    const shortsRes = detectPlatform('https://www.youtube.com/shorts/dQw4w9WgXcQ');
    expect(shortsRes.platform).toBe('youtube');
    expect(shortsRes.videoId).toBe('dQw4w9WgXcQ');
  });

  it('detects standard and short TikTok URLs', () => {
    const std = detectPlatform('https://www.tiktok.com/@scout2015/video/6718335390845095173');
    expect(std.platform).toBe('tiktok');
    expect(std.videoId).toBe('6718335390845095173');
    expect(std.isShortLink).toBe(false);

    const short = detectPlatform('https://vm.tiktok.com/ZM8abcdef/');
    expect(short.platform).toBe('tiktok');
    expect(short.videoId).toBe('ZM8abcdef');
    expect(short.isShortLink).toBe(true);
  });

  it('detects Instagram, Facebook, X, and Reddit URLs', () => {
    expect(detectPlatform('https://www.instagram.com/reel/C8xyz1234/').platform).toBe('instagram');
    expect(detectPlatform('https://fb.watch/abc123xyz/').platform).toBe('facebook');
    expect(detectPlatform('https://x.com/user/status/1234567890123456789').platform).toBe('twitter');
    expect(detectPlatform('https://www.reddit.com/r/videos/comments/1abc23/title/').platform).toBe('reddit');
  });

  it('rejects unsupported domains and malformed URLs', () => {
    expect(() => detectPlatform('not-a-url')).toThrow();
    expect(() => detectPlatform('https://evil.example.com/video.mp4')).toThrow();
    expect(() => validateExternalUrl('ftp://www.youtube.com/watch?v=dQw4w9WgXcQ')).toThrow();
    expect(() => validateExternalUrl('https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ')).toThrow();
  });

  it('blocks SSRF targets: localhost, internal hostnames, and private/metadata IPs', () => {
    expect(() => validateExternalUrl('http://localhost:4000/api/health')).toThrow();
    expect(() => validateExternalUrl('http://127.0.0.1/admin')).toThrow();
    expect(() => validateExternalUrl('http://169.254.169.254/latest/meta-data/')).toThrow();
    expect(() => validateExternalUrl('http://metadata.internal/')).toThrow();

    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
  });
});
