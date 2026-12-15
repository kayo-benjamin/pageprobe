import type { AuditOptions, RedirectHop } from './types.js';

export const DEFAULT_USER_AGENT = 'pageprobe/0.4.0 (+https://github.com/kayo-benjamin/pageprobe)';
export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_HTML_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 10;

export interface FetchedPage {
  finalUrl: string;
  status: number;
  headers: Headers;
  body: string;
  bytes: number;
  ttfbMs: number;
  redirects: RedirectHop[];
}

export interface FetchedResource {
  url: string;
  finalUrl: string;
  status: number;
  ok: boolean;
  headers: Headers;
  body?: string;
  error?: string;
}

/**
 * Checks whether a URL targets localhost or loopback addresses.
 */
export function isLocalHost(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0';
}

/**
 * Normalizes a user-supplied URL string by prepending an appropriate scheme when omitted
 * and rejecting non-HTTP(S) protocols.
 */
export function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('URL cannot be empty.');
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    const hostPart = candidate.split(/[/?#]/)[0]?.toLowerCase() ?? '';
    const isLocal =
      hostPart === 'localhost' ||
      hostPart.startsWith('localhost:') ||
      hostPart === '127.0.0.1' ||
      hostPart.startsWith('127.0.0.1:') ||
      hostPart === '0.0.0.0' ||
      hostPart.startsWith('0.0.0.0:');
    candidate = `${isLocal ? 'http' : 'https'}://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid URL: "${input}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Only http: and https: are supported.`);
  }

  return parsed.toString();
}

async function readTextLimited(response: Response, maxBytes: number): Promise<{ body: string; bytes: number }> {
  const buffer = await response.arrayBuffer();
  const sliced = buffer.byteLength > maxBytes ? buffer.slice(0, maxBytes) : buffer;
  const body = new TextDecoder('utf-8', { fatal: false }).decode(sliced);
  return { body, bytes: buffer.byteLength };
}

/**
 * Filters custom HTTP headers so they are only attached to requests matching `allowedOrigin`,
 * preventing leakage of sensitive auth/staging tokens to third-party domains.
 */
export function filterHeadersForOrigin(
  customHeaders: Record<string, string> | undefined,
  targetUrl: string,
  allowedOrigin?: string,
): Record<string, string> {
  if (!customHeaders) return {};
  if (allowedOrigin) {
    try {
      if (new URL(targetUrl).origin !== allowedOrigin) {
        return {};
      }
    } catch {
      return {};
    }
  }
  return { ...customHeaders };
}

/**
 * Fetches the target HTML page while manually tracking redirects and measuring TTFB.
 */
export async function fetchPage(inputUrl: string, options: AuditOptions = {}): Promise<FetchedPage> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const initialOrigin = new URL(inputUrl).origin;

  let currentUrl = inputUrl;
  const visited = new Set<string>([currentUrl]);
  const redirects: RedirectHop[] = [];

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const start = performance.now();
    const scopedHeaders = filterHeadersForOrigin(options.headers, currentUrl, initialOrigin);
    const response = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        ...scopedHeaders,
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    const ttfbMs = Math.round(performance.now() - start);

    const isRedirect = response.status >= 300 && response.status < 400;
    const location = response.headers.get('location');

    if (isRedirect && location) {
      const nextUrl = new URL(location, currentUrl).toString();
      redirects.push({
        url: currentUrl,
        status: response.status,
        location: nextUrl,
      });

      if (visited.has(nextUrl)) {
        throw new Error(`Redirect loop detected at ${nextUrl}`);
      }
      visited.add(nextUrl);
      currentUrl = nextUrl;
      // Drain body to release underlying socket if present
      await response.arrayBuffer().catch(() => undefined);
      continue;
    }

    const { body, bytes } = await readTextLimited(response, MAX_HTML_BYTES);

    return {
      finalUrl: response.url || currentUrl,
      status: response.status,
      headers: response.headers,
      body,
      bytes,
      ttfbMs,
      redirects,
    };
  }

  throw new Error(`Exceeded maximum redirect limit (${MAX_REDIRECTS}).`);
}

/**
 * Fetches an auxiliary resource (robots.txt, sitemap, og:image, page link).
 * When `needBody` is false, prefers HEAD with GET fallback on 403/405/501.
 */
export async function fetchResource(
  url: string,
  options: AuditOptions & { needBody?: boolean; allowedOrigin?: string } = {},
): Promise<FetchedResource> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const needBody = options.needBody ?? false;
  const scopedHeaders = filterHeadersForOrigin(options.headers, url, options.allowedOrigin);

  try {
    let response = await fetchFn(url, {
      method: needBody ? 'GET' : 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        ...scopedHeaders,
        'User-Agent': userAgent,
      },
    });

    if (!needBody && (response.status === 405 || response.status === 501 || response.status === 403)) {
      await response.arrayBuffer().catch(() => undefined);
      response = await fetchFn(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          ...scopedHeaders,
          'User-Agent': userAgent,
        },
      });
    }

    let body: string | undefined;
    if (needBody) {
      const text = await readTextLimited(response, MAX_HTML_BYTES);
      body = text.body;
    } else {
      await response.arrayBuffer().catch(() => undefined);
    }

    return {
      url,
      finalUrl: response.url || url,
      status: response.status,
      ok: response.status >= 200 && response.status < 400,
      headers: response.headers,
      body,
    };
  } catch (err) {
    return {
      url,
      finalUrl: url,
      status: 0,
      ok: false,
      headers: new Headers(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Maps items through an async function with bounded concurrency, preserving order.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.floor(concurrency));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index]!, index);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
