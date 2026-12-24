import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from '../utils/errors.js';

export const PLATFORM_DOMAIN_ALLOWLIST: Record<string, string[]> = {
  youtube: [
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
  ],
  tiktok: [
    'tiktok.com',
    'www.tiktok.com',
    'm.tiktok.com',
    'vm.tiktok.com',
    'vt.tiktok.com',
  ],
  instagram: ['instagram.com', 'www.instagram.com', 'm.instagram.com'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'],
  twitter: ['twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'x.com', 'www.x.com'],
  reddit: ['reddit.com', 'www.reddit.com', 'old.reddit.com', 'v.redd.it', 'redd.it'],
};

const ALL_ALLOWED_DOMAINS = new Set(
  Object.values(PLATFORM_DOMAIN_ALLOWLIST).flat()
);

/**
 * Checks whether an IPv4 or IPv6 address is private, loopback, link-local,
 * multicast, or otherwise non-public (SSRF protection).
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.replace(/^\[|\]$/g, '').toLowerCase();

  // IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1)
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice('::ffff:'.length);
    if (net.isIPv4(v4)) {
      return isPrivateOrReservedIp(v4);
    }
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;

    if (a === 0) return true; // 0.0.0.0/8 ("this" network)
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && parts[2] === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
    if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // Multicast & reserved (224.0.0.0/4+)
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe80:')) return true; // Link-local fe80::/10
    if (normalized.startsWith('ff')) return true; // Multicast ff00::/8
    return false;
  }

  // Anything not a valid IP is treated conservatively
  return true;
}

export interface ValidatedUrlResult {
  url: URL;
  hostname: string;
}

/**
 * Validates URL syntax, scheme, domain allowlist, and blocks IP literals / private hostnames.
 */
export function validateExternalUrl(rawUrl: string, allowedDomains: Set<string> = ALL_ALLOWED_DOMAINS): ValidatedUrlResult {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new AppError('A valid URL string is required.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    throw new AppError('URL exceeds maximum allowed length.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError('Invalid URL format. Please include https:// and a supported video link.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError('Only HTTP and HTTPS URLs are permitted.', {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  if (parsed.username || parsed.password) {
    throw new AppError('URLs containing embedded credentials are not permitted.', {
      statusCode: 400,
      code: 'SSRF_BLOCKED',
    });
  }

  const hostname = parsed.hostname.toLowerCase();

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    net.isIP(hostname) !== 0
  ) {
    throw new AppError('Direct IP addresses and local/internal hostnames are blocked.', {
      statusCode: 403,
      code: 'SSRF_BLOCKED',
    });
  }

  if (!allowedDomains.has(hostname)) {
    throw new AppError(
      `Domain "${hostname}" is not in the supported platform allowlist.`,
      {
        statusCode: 400,
        code: 'UNSUPPORTED_PLATFORM',
        details: { hostname },
      }
    );
  }

  return { url: parsed, hostname };
}

/**
 * Resolves DNS for a hostname and ensures none of the resolved IPs are private/reserved.
 */
export async function assertPublicDnsResolution(hostname: string): Promise<void> {
  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new AppError(`Unable to resolve hostname "${hostname}".`, {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  if (!records.length) {
    throw new AppError(`No DNS records found for "${hostname}".`, {
      statusCode: 400,
      code: 'INVALID_URL',
    });
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new AppError('Target hostname resolved to a private or reserved IP address.', {
        statusCode: 403,
        code: 'SSRF_BLOCKED',
      });
    }
  }
}

/**
 * Safely follows HTTP redirects (e.g. vm.tiktok.com, youtu.be) while validating
 * every hop against the domain allowlist and SSRF DNS check.
 */
export async function resolveSafeRedirects(
  initialUrl: string,
  allowedDomains: Set<string> = ALL_ALLOWED_DOMAINS,
  maxRedirects = 5,
  timeoutMs = 10000
): Promise<string> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const { url, hostname } = validateExternalUrl(currentUrl, allowedDomains);
    await assertPublicDnsResolution(hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });

      // Cancel body immediately so we don't download full pages during redirect checks
      await response.body?.cancel().catch(() => undefined);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return url.toString();
        }
        const nextUrl = new URL(location, url).toString();
        currentUrl = nextUrl;
        continue;
      }

      return url.toString();
    } catch (error) {
      if (error instanceof AppError) throw error;
      if ((error as Error).name === 'AbortError') {
        throw new AppError('Timed out while resolving video URL.', {
          statusCode: 504,
          code: 'TIMEOUT',
          retryable: true,
        });
      }
      throw new AppError('Failed to reach target platform URL.', {
        statusCode: 502,
        code: 'PROVIDER_ERROR',
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AppError('Too many redirects while resolving video URL.', {
    statusCode: 400,
    code: 'INVALID_URL',
  });
}
