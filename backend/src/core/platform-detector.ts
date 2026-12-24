import { PlatformDetectionResult, SupportedPlatform } from '../types/video.types.js';
import { AppError } from '../utils/errors.js';
import { PLATFORM_DOMAIN_ALLOWLIST, validateExternalUrl } from './url-validator.js';

function matchHost(hostname: string, platform: SupportedPlatform): boolean {
  return PLATFORM_DOMAIN_ALLOWLIST[platform].includes(hostname);
}

/**
 * Detects the video platform, extracts the canonical video ID, and normalizes the URL.
 * Rejects unsupported domains or malformed platform URLs.
 */
export function detectPlatform(rawUrl: string): PlatformDetectionResult {
  const { url, hostname } = validateExternalUrl(rawUrl);

  // 1. YouTube
  if (matchHost(hostname, 'youtube')) {
    if (hostname === 'youtu.be') {
      const id = url.pathname.replace(/^\/+/, '').split('/')[0];
      if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
        throw new AppError('Invalid youtu.be video ID.', {
          statusCode: 400,
          code: 'INVALID_URL',
        });
      }
      return {
        platform: 'youtube',
        videoId: id,
        normalizedUrl: `https://www.youtube.com/watch?v=${id}`,
        isShortLink: true,
      };
    }

    // Standard watch?v=
    const vParam = url.searchParams.get('v');
    if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
      return {
        platform: 'youtube',
        videoId: vParam,
        normalizedUrl: `https://www.youtube.com/watch?v=${vParam}`,
        isShortLink: false,
      };
    }

    // /shorts/ID or /embed/ID or /live/ID
    const pathMatch = url.pathname.match(/^\/(shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
    if (pathMatch) {
      const id = pathMatch[2];
      return {
        platform: 'youtube',
        videoId: id,
        normalizedUrl: `https://www.youtube.com/watch?v=${id}`,
        isShortLink: false,
      };
    }

    throw new AppError('Could not extract a valid YouTube video ID from this URL.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  // 2. TikTok
  if (matchHost(hostname, 'tiktok')) {
    if (hostname === 'vm.tiktok.com' || hostname === 'vt.tiktok.com') {
      const code = url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
      if (!code || code.length < 4) {
        throw new AppError('Invalid TikTok short link.', {
          statusCode: 400,
          code: 'INVALID_URL',
        });
      }
      return {
        platform: 'tiktok',
        videoId: code,
        normalizedUrl: url.toString(),
        isShortLink: true,
      };
    }

    // /@username/video/1234567890
    const standardMatch = url.pathname.match(/\/@[^/]+\/(video|photo)\/(\d+)/);
    if (standardMatch) {
      return {
        platform: 'tiktok',
        videoId: standardMatch[2],
        normalizedUrl: `https://www.tiktok.com${url.pathname}`,
        isShortLink: false,
      };
    }

    // /t/CODE
    const tMatch = url.pathname.match(/^\/t\/([A-Za-z0-9_-]+)/);
    if (tMatch) {
      return {
        platform: 'tiktok',
        videoId: tMatch[1],
        normalizedUrl: url.toString(),
        isShortLink: true,
      };
    }

    throw new AppError('Could not extract a valid TikTok video ID from this URL.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  // 3. Instagram
  if (matchHost(hostname, 'instagram')) {
    const igMatch = url.pathname.match(/^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/);
    if (igMatch) {
      return {
        platform: 'instagram',
        videoId: igMatch[2],
        normalizedUrl: `https://www.instagram.com/${igMatch[1]}/${igMatch[2]}/`,
        isShortLink: false,
      };
    }
    throw new AppError('Invalid Instagram Reel or post URL.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  // 4. Facebook
  if (matchHost(hostname, 'facebook')) {
    if (hostname === 'fb.watch') {
      const code = url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
      if (!code) {
        throw new AppError('Invalid fb.watch URL.', { statusCode: 400, code: 'INVALID_URL' });
      }
      return {
        platform: 'facebook',
        videoId: code,
        normalizedUrl: url.toString(),
        isShortLink: true,
      };
    }

    const fbMatch = url.pathname.match(/\/(videos|reel|watch)\/(\d+)/);
    const vParam = url.searchParams.get('v');
    const id = fbMatch?.[2] ?? vParam;
    if (id) {
      return {
        platform: 'facebook',
        videoId: id,
        normalizedUrl: url.toString(),
        isShortLink: false,
      };
    }
    throw new AppError('Could not extract a Facebook video ID from this URL.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  // 5. X / Twitter
  if (matchHost(hostname, 'twitter')) {
    const xMatch = url.pathname.match(/^\/[^/]+\/status\/(\d+)/);
    if (xMatch) {
      return {
        platform: 'twitter',
        videoId: xMatch[1],
        normalizedUrl: `https://x.com${url.pathname}`,
        isShortLink: false,
      };
    }
    throw new AppError('Invalid X (Twitter) status URL.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  // 6. Reddit
  if (matchHost(hostname, 'reddit')) {
    if (hostname === 'v.redd.it' || hostname === 'redd.it') {
      const id = url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
      if (!id) {
        throw new AppError('Invalid Reddit short URL.', { statusCode: 400, code: 'INVALID_URL' });
      }
      return {
        platform: 'reddit',
        videoId: id,
        normalizedUrl: url.toString(),
        isShortLink: true,
      };
    }

    const rMatch = url.pathname.match(/^\/r\/[^/]+\/comments\/([A-Za-z0-9]+)/);
    if (rMatch) {
      return {
        platform: 'reddit',
        videoId: rMatch[1],
        normalizedUrl: `https://www.reddit.com${url.pathname}`,
        isShortLink: false,
      };
    }
    throw new AppError('Invalid Reddit post URL.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  throw new AppError('Unsupported video platform.', {
    statusCode: 400,
    code: 'UNSUPPORTED_PLATFORM',
  });
}
