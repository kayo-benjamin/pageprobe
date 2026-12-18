import { describe, expect, it } from 'vitest';
import { runAccessibilityChecks } from '../src/checks/accessibility.js';
import type { AuditContext } from '../src/checks/context.js';
import { runLinksChecks } from '../src/checks/links.js';
import { runPerformanceChecks } from '../src/checks/performance.js';
import { runSecurityChecks } from '../src/checks/security.js';
import { runSeoChecks } from '../src/checks/seo.js';
import { runSocialChecks } from '../src/checks/social.js';
import { normalizeUrl } from '../src/fetcher.js';
import { parseHtml } from '../src/html.js';

function makeContext(
  urlStr: string,
  html: string,
  headersInit: Record<string, string> = {},
  overrides: Partial<AuditContext['page']> = {},
  fetchImpl?: typeof fetch,
): AuditContext {
  const url = new URL(urlStr);
  const headers = new Headers(headersInit);
  return {
    inputUrl: urlStr,
    url,
    parsed: parseHtml(html),
    options: fetchImpl ? { fetchImpl } : {},
    page: {
      finalUrl: urlStr,
      status: 200,
      headers,
      body: html,
      bytes: Buffer.byteLength(html, 'utf8'),
      ttfbMs: 120,
      redirects: [],
      ...overrides,
    },
  };
}

describe('normalizeUrl', () => {
  it('adds https for domains and http for localhost', () => {
    expect(normalizeUrl('example.com')).toBe('https://example.com/');
    expect(normalizeUrl('localhost:3000/test')).toBe('http://localhost:3000/test');
    expect(normalizeUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
  });

  it('rejects unsupported protocols', () => {
    expect(() => normalizeUrl('ftp://example.com')).toThrow(/Unsupported protocol/);
    expect(() => normalizeUrl('   ')).toThrow(/cannot be empty/);
  });
});

describe('security checks', () => {
  it('passes strong HTTPS headers and catches remote HTTP + mixed content', async () => {
    const mockFetch: typeof fetch = async () => new Response('', { status: 404 });

    const goodCtx = makeContext(
      'https://example.com/',
      '<html><head><link rel="stylesheet" href="https://example.com/a.css"></head></html>',
      {
        'strict-transport-security': 'max-age=31536000; includeSubDomains',
        'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'permissions-policy': 'camera=()',
      },
      {},
      mockFetch,
    );
    const good = await runSecurityChecks(goodCtx);
    expect(good.every((c) => c.status === 'pass' || c.status === 'info')).toBe(true);

    const badCtx = makeContext(
      'https://example.com/',
      '<html><body><img src="http://cdn.example.com/x.png" alt="x"></body></html>',
      { 'x-powered-by': 'Express' },
      {},
      mockFetch,
    );
    const bad = await runSecurityChecks(badCtx);
    expect(bad.find((c) => c.id === 'mixed-content')?.status).toBe('fail');
    expect(bad.find((c) => c.id === 'server-tech-leak')?.status).toBe('warn');

    const remoteHttpCtx = makeContext('http://example.com/', '<html></html>', {}, {}, mockFetch);
    const remoteHttp = await runSecurityChecks(remoteHttpCtx);
    expect(remoteHttp.find((c) => c.id === 'https-enabled')?.status).toBe('fail');
  });
});

describe('seo and social checks', () => {
  it('validates robots, sitemap, json-ld, and og:image', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const target = String(input);
      if (target.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n', {
          status: 200,
        });
      }
      if (target.endsWith('/sitemap.xml')) {
        return new Response('<urlset><url><loc>https://example.com/</loc></url></urlset>', {
          status: 200,
        });
      }
      if (target.endsWith('/og.png')) {
        return new Response('', { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return new Response('Not found', { status: 404 });
    };

    const html = `<html lang="en">
      <head>
        <title>Awesome Developer Tool for Web Audits</title>
        <meta name="description" content="Audit any web page in seconds for security headers, SEO, social previews, accessibility, and links.">
        <link rel="canonical" href="https://example.com/">
        <meta property="og:title" content="Awesome Tool">
        <meta property="og:description" content="Audit web pages fast.">
        <meta property="og:url" content="https://example.com/">
        <meta property="og:type" content="website">
        <meta property="og:image" content="/og.png">
        <meta name="twitter:card" content="summary_large_image">
        <script type="application/ld+json">{"@type":"SoftwareApplication","name":"pageprobe"}</script>
      </head>
      <body><h1>Awesome Tool</h1></body>
    </html>`;

    const ctx = makeContext('https://example.com/', html, {}, {}, mockFetch);
    const seo = await runSeoChecks(ctx);
    const social = await runSocialChecks(ctx);

    expect(seo.every((c) => c.status === 'pass')).toBe(true);
    expect(social.every((c) => c.status === 'pass')).toBe(true);
  });

  it('flags disallow-all robots.txt and malformed JSON-LD', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const target = String(input);
      if (target.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nDisallow: /\n', { status: 200 });
      }
      return new Response('missing', { status: 404 });
    };

    const html = `<html><head><script type="application/ld+json">{bad json</script></head><body></body></html>`;
    const ctx = makeContext('https://example.com/', html, {}, {}, mockFetch);
    const seo = await runSeoChecks(ctx);

    expect(seo.find((c) => c.id === 'robots-txt')?.status).toBe('fail');
    expect(seo.find((c) => c.id === 'structured-data')?.status).toBe('fail');
    expect(seo.find((c) => c.id === 'title-tag')?.status).toBe('fail');
  });
});

describe('accessibility, links, and performance checks', () => {
  it('catches missing alt, zoom lock, skipped headings, and broken internal links while allowing external 403', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const target = String(input);
      if (target === 'https://example.com/favicon.ico') return new Response('', { status: 200 });
      if (target === 'https://example.com/broken') return new Response('', { status: 404 });
      if (target === 'https://linkedin.com/in/demo') return new Response('', { status: 403 });
      return new Response('', { status: 200 });
    };

    const html = `<html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
        <script src="/sync.js"></script>
      </head>
      <body>
        <h1>Top</h1>
        <h3>Skipped H2</h3>
        <img src="/a.png" alt="">
        <img src="/b.png">
        <a href="/broken">Broken</a>
        <a href="https://linkedin.com/in/demo">LinkedIn</a>
        <input type="text" id="unlabeled">
      </body>
    </html>`;

    const ctx = makeContext('https://example.com/', html, {}, { bytes: 2048, ttfbMs: 1800 }, mockFetch);
    const a11y = await runAccessibilityChecks(ctx);
    const links = await runLinksChecks(ctx);
    const perf = await runPerformanceChecks(ctx);

    expect(a11y.find((c) => c.id === 'html-lang')?.status).toBe('fail');
    expect(a11y.find((c) => c.id === 'viewport-zoom')?.status).toBe('fail');
    expect(a11y.find((c) => c.id === 'img-alt')?.status).toBe('fail');
    expect(a11y.find((c) => c.id === 'form-labels')?.status).toBe('fail');
    expect(a11y.find((c) => c.id === 'heading-hierarchy')?.status).toBe('warn');

    expect(links.find((c) => c.id === 'broken-links')?.status).toBe('fail');

    expect(perf.find((c) => c.id === 'ttfb')?.status).toBe('fail');
    expect(perf.find((c) => c.id === 'compression')?.status).toBe('warn');
    expect(perf.find((c) => c.id === 'render-blocking-scripts')?.status).toBe('warn');
    expect(perf.find((c) => c.id === 'image-dimensions')?.status).toBe('warn');
  });

  it('treats external 403 bot-protection without internal failures as passing links check', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const target = String(input);
      if (target === 'https://example.com/favicon.ico') return new Response('', { status: 200 });
      if (target === 'https://linkedin.com/in/demo') return new Response('', { status: 403 });
      return new Response('', { status: 200 });
    };

    const html = `<html><body><a href="https://linkedin.com/in/demo">Profile</a></body></html>`;
    const ctx = makeContext('https://example.com/', html, {}, {}, mockFetch);
    const links = await runLinksChecks(ctx);
    const check = links.find((c) => c.id === 'broken-links');
    expect(check?.status).toBe('pass');
    expect(check?.message).toContain('403/429');
  });
});

describe('v0.2.0 security checks', () => {
  it('flags external target="_blank" links missing rel="noopener" and validates security.txt', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const target = String(input);
      if (target.endsWith('/.well-known/security.txt')) {
        return new Response('Contact: mailto:security@example.com\nExpires: 2027-01-01T00:00:00Z\n', {
          status: 200,
        });
      }
      return new Response('', { status: 404 });
    };

    const html = `<html><body>
      <a href="https://external.example/ok" target="_blank" rel="noopener noreferrer">Safe</a>
      <a href="https://external.example/bad" target="_blank">Unsafe</a>
      <a href="/internal" target="_blank">Internal</a>
    </body></html>`;

    const ctx = makeContext('https://example.com/', html, {}, {}, mockFetch);
    const checks = await runSecurityChecks(ctx);

    expect(checks.find((c) => c.id === 'unsafe-target-blank')?.status).toBe('warn');
    expect(checks.find((c) => c.id === 'security-txt')?.status).toBe('pass');
  });
});

describe('Set-Cookie security attributes', () => {
  const mockFetch: typeof fetch = async () => new Response('', { status: 404 });

  async function cookieCheck(
    urlStr: string,
    headersInit: Record<string, string>,
    appendCookies: string[] = [],
  ) {
    const ctx = makeContext(urlStr, '<html></html>', headersInit, {}, mockFetch);
    for (const cookie of appendCookies) ctx.page.headers.append('set-cookie', cookie);
    const checks = await runSecurityChecks(ctx);
    return checks.find((c) => c.id === 'cookie-security');
  }

  it('emits an info check when no cookies are set', async () => {
    const check = await cookieCheck('https://example.com/', {});
    expect(check?.status).toBe('info');
    expect(check?.weight).toBe(0);
    expect(check?.message).toContain('No cookies');
  });

  it('passes when every cookie sets Secure, HttpOnly, and SameSite (case-insensitive)', async () => {
    const check = await cookieCheck('https://example.com/', {
      'set-cookie': 'session=abc123; secure; httponly; samesite=strict; Path=/',
    });
    expect(check?.status).toBe('pass');
    expect(check?.weight).toBeGreaterThan(0);
    expect(check?.message).toContain('All 1 cookie(s)');
  });

  it('warns with remediation when a cookie lacks all three attributes', async () => {
    const check = await cookieCheck('https://example.com/', {
      'set-cookie': 'session=abc123; Path=/',
    });
    expect(check?.status).toBe('warn');
    expect(check?.message).toContain('session');
    expect(check?.message).toContain('Secure');
    expect(check?.message).toContain('HttpOnly');
    expect(check?.message).toContain('SameSite');
    expect(check?.recommendation).toContain('Secure');
    expect(check?.recommendation).toContain('HttpOnly');
    expect(check?.recommendation).toContain('SameSite=Lax');
    expect(check?.details?.cookies).toEqual([
      { name: 'session', missing: ['Secure', 'HttpOnly', 'SameSite'] },
    ]);
  });

  it('warns naming only the attributes that are actually missing', async () => {
    const check = await cookieCheck('https://example.com/', {
      'set-cookie': 'session=abc123; Secure; Path=/',
    });
    expect(check?.status).toBe('warn');
    expect(check?.details?.cookies).toEqual([
      { name: 'session', missing: ['HttpOnly', 'SameSite'] },
    ]);
  });

  it('treats a valueless SameSite attribute as missing', async () => {
    const check = await cookieCheck('https://example.com/', {
      'set-cookie': 'session=abc123; Secure; HttpOnly; SameSite',
    });
    expect(check?.status).toBe('warn');
    expect(check?.details?.cookies).toEqual([{ name: 'session', missing: ['SameSite'] }]);
  });

  it('flags only the insecure cookies when several cookies are set', async () => {
    const check = await cookieCheck(
      'https://example.com/',
      {},
      [
        'good=1; Secure; HttpOnly; SameSite=Lax',
        'bad=2; Path=/',
        'also-good=3; Secure; HttpOnly; SameSite=None',
      ],
    );
    expect(check?.status).toBe('warn');
    expect(check?.message).toContain('1 of 3 cookie(s)');
    expect(check?.details?.cookies).toEqual([
      { name: 'bad', missing: ['Secure', 'HttpOnly', 'SameSite'] },
    ]);
  });

  it('does not split a combined header on the comma inside an Expires date', async () => {
    const check = await cookieCheck('https://example.com/', {
      'set-cookie':
        'good=1; Expires=Wed, 21 Oct 2015 07:28:00 GMT; Secure; HttpOnly; SameSite=Lax, bad=2; Path=/',
    });
    expect(check?.status).toBe('warn');
    expect(check?.message).toContain('1 of 2 cookie(s)');
    expect(check?.details?.cookies).toEqual([
      { name: 'bad', missing: ['Secure', 'HttpOnly', 'SameSite'] },
    ]);
  });

  it('skips the check with info on non-HTTPS pages', async () => {
    const check = await cookieCheck('http://example.com/', {
      'set-cookie': 'session=abc123; Path=/',
    });
    expect(check?.status).toBe('info');
    expect(check?.weight).toBe(0);
  });
});
