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

    expect(seo.every((c) => c.status === 'pass' || c.status === 'info')).toBe(true);
    expect(social.every((c) => c.status === 'pass')).toBe(true);
  });

  it.each([
    { length: '5000001', width: '1200', height: '630', status: 'warn', reason: '5 MB' },
    { length: '5000000', width: '600', height: '315', status: 'pass', reason: 'reachable' },
    { length: undefined, width: '599', height: '630', status: 'warn', reason: '599px' },
    { length: '1024', width: '1200', height: '314', status: 'warn', reason: '314px' },
    { length: '1e9', width: '300px', height: '', status: 'pass', reason: 'reachable' },
  ])('checks og:image metadata with one request ($length bytes, $width × $height)', async ({
    length, width, height, status, reason,
  }) => {
    const requests: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      requests.push(`${init?.method} ${String(input)}`);
      const headers = new Headers({ 'content-type': 'image/png' });
      if (length !== undefined) headers.set('content-length', length);
      return new Response(null, { status: 200, headers });
    };
    const html = `<meta property="og:image" content="/og.png">
      <meta property="og:image:width" content="${width}">
      <meta property="og:image:height" content="${height}">`;
    const results = await runSocialChecks(makeContext('https://example.com/', html, {}, {}, fetchImpl));
    const image = results.find((c) => c.id === 'og-image');

    expect(image?.status).toBe(status);
    expect(image?.message).toContain(reason);
    expect(requests).toEqual(['HEAD https://example.com/og.png']);
  });

  it('uses only the dimensions attached to the selected Open Graph image', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(null, { status: 200, headers: { 'content-type': 'image/png' } });
    const html = `<meta property="og:image" content="/primary.png">
      <meta property="og:image:url" content="/primary.png">
      <meta property="og:image:width" content="1200">
      <meta property="og:image" content="/secondary.png">
      <meta property="og:image:height" content="40">`;
    const results = await runSocialChecks(makeContext('https://example.com/', html, {}, {}, fetchImpl));
    expect(results.find((c) => c.id === 'og-image')?.status).toBe('pass');
  });

  const narrow = '<meta property="og:image:width" content="320">';
  it.each([
    { tags: `<meta property="og:image:url" content="/og.png">${narrow}`, status: 'warn' },
    {
      tags: `<meta property="og:image" content="/og.png"><meta property="og:image:url" content="https://example.com/og.png">${narrow}`,
      status: 'warn',
    },
    {
      tags: `<meta property="og:image:url" content="https://example.com/og.png">${narrow}<meta property="og:image" content="/og.png">`,
      status: 'warn',
    },
    {
      tags: `<meta property="og:image:url" content="/earlier.png">${narrow}<meta property="og:image" content="/og.png">`,
      status: 'pass',
    },
    {
      tags: `<meta property="og:image:url" content="/og.png"><meta property="og:image:url" content="/earlier.png"><meta property="og:image" content="/og.png">${narrow}`,
      status: 'warn',
    },
  ])('checks dimension declarations for the selected image with aliases ($status)', async ({ tags, status }) => {
    const fetchImpl: typeof fetch = async () =>
      new Response(null, { status: 200, headers: { 'content-type': 'image/png' } });
    const results = await runSocialChecks(makeContext('https://example.com/', tags, {}, {}, fetchImpl));
    const image = results.find((c) => c.id === 'og-image');

    expect(image?.status).toBe(status);
    expect(image?.details?.url).toBe('https://example.com/og.png');
    if (status === 'warn') expect(image?.message).toContain('320px');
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

  it('validates the canonical URL against the final URL', async () => {
    const mockFetch: typeof fetch = async () => new Response('missing', { status: 404 });
    const canonicalStatus = async (pageUrl: string, href: string) => {
      const html = `<html><head><link rel="canonical" href="${href}"></head><body></body></html>`;
      const seo = await runSeoChecks(makeContext(pageUrl, html, {}, {}, mockFetch));
      return seo.find((c) => c.id === 'canonical-link');
    };

    // Exact match, relative href, and trailing-slash difference all pass.
    expect((await canonicalStatus('https://example.com/page', 'https://example.com/page'))?.status).toBe('pass');
    expect((await canonicalStatus('https://example.com/page', '/page'))?.status).toBe('pass');
    expect((await canonicalStatus('https://example.com/page/', 'https://example.com/page'))?.status).toBe('pass');
    expect((await canonicalStatus('https://example.com/page?a=1', '/page?a=1'))?.status).toBe('pass');

    // Different path, origin, or query warns and names both URLs.
    const otherPath = await canonicalStatus('https://example.com/page', 'https://example.com/other');
    expect(otherPath?.status).toBe('warn');
    expect(otherPath?.message).toContain('https://example.com/other');
    expect(otherPath?.message).toContain('https://example.com/page');
    expect((await canonicalStatus('https://example.com/page', 'https://other.example/page'))?.status).toBe('warn');
    expect((await canonicalStatus('https://example.com/page?a=1', '/page?a=2'))?.status).toBe('warn');

    // Non-http(s) canonical warns instead of passing on presence alone.
    expect((await canonicalStatus('https://example.com/page', 'javascript:void(0)'))?.status).toBe('warn');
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

describe('v0.3.0 SPA/CSR shell advisory', () => {
  it('emits csr-shell info check on minimal React/Vite SPA shell and omits it on SSR pages', async () => {
    const mockFetch: typeof fetch = async () => new Response('', { status: 404 });

    const spaHtml = `<!doctype html><html lang="en"><head><title>My React App Title</title><script type="module" src="/assets/index.js"></script></head><body><div id="root"></div><noscript>Enable JS</noscript></body></html>`;
    const spaCtx = makeContext('https://example.com/', spaHtml, {}, {}, mockFetch);
    const spaChecks = await runSeoChecks(spaCtx);
    expect(spaChecks.find((c) => c.id === 'csr-shell')?.status).toBe('info');

    const ssrHtml = `<!doctype html><html lang="en"><head><title>Server Rendered Page</title><script src="/app.js" defer></script></head><body><main><h1>Server Rendered Page</h1><p>This page already renders meaningful text content on the server for users and search engines.</p></main></body></html>`;
    const ssrCtx = makeContext('https://example.com/', ssrHtml, {}, {}, mockFetch);
    const ssrChecks = await runSeoChecks(ssrCtx);
    expect(ssrChecks.find((c) => c.id === 'csr-shell')).toBeUndefined();
  });
});

describe('accessibility duplicate-ids, positive-tabindex, and aria-labelledby checks', () => {
  it('flags duplicate IDs and positive tabindex values while accepting 0, -1, and aria-labelledby', async () => {
    const badHtml = `<html lang="en">
      <head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
      <body>
        <main>
          <label for="email">Email</label>
          <input id="email" type="email" />
          <input id="email" type="text" aria-label="Secondary" />
          <div id="dup" tabindex="3">High tab</div>
          <span id="dup">Dup span</span>
          <button tabindex="0" aria-labelledby="btn-lbl"></button>
          <a href="/go" tabindex="-1" aria-labelledby="link-lbl"></a>
          <span id="btn-lbl">Save</span>
          <span id="link-lbl">Go</span>
        </main>
      </body>
    </html>`;

    const badChecks = await runAccessibilityChecks(makeContext('https://example.com/', badHtml));
    const dupCheck = badChecks.find((c) => c.id === 'duplicate-ids');
    expect(dupCheck?.status).toBe('fail');
    expect(dupCheck?.message).toContain('email');
    expect(dupCheck?.message).toContain('dup');
    expect(dupCheck?.message).toContain('<label for>');

    const tabCheck = badChecks.find((c) => c.id === 'positive-tabindex');
    expect(tabCheck?.status).toBe('warn');
    expect(tabCheck?.message).toContain('<div tabindex="3">');

    // Links/buttons with aria-labelledby should be recognized as named
    expect(badChecks.find((c) => c.id === 'interactive-accessible-names')?.status).toBe('pass');

    const goodHtml = `<html lang="en">
      <head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
      <body>
        <main>
          <div id="unique-1" tabindex="0">Focusable</div>
          <div id="unique-2" tabindex="-1">Programmatic</div>
        </main>
      </body>
    </html>`;

    const goodChecks = await runAccessibilityChecks(makeContext('https://example.com/', goodHtml));
    expect(goodChecks.find((c) => c.id === 'duplicate-ids')?.status).toBe('pass');
    expect(goodChecks.find((c) => c.id === 'positive-tabindex')?.status).toBe('pass');
  });
});

describe('accessibility broken-aria-references check', () => {
  const page = (body: string) => `<html lang="en">
    <head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
    <body><main>${body}</main></body>
  </html>`;

  it('passes when every referenced ID exists, including multi-ID values and IDs defined later', async () => {
    const checks = await runAccessibilityChecks(
      makeContext(
        'https://example.com/',
        page(`
          <label id="email-label">Email</label>
          <input id="email" aria-labelledby="email-label" aria-describedby="  email-hint   email-error " />
          <button aria-labelledby="save-label"></button>
          <p id="email-hint">We never share it.</p>
          <p id="email-error">Required.</p>
          <span id="save-label">Save</span>
        `),
      ),
    );
    const check = checks.find((c) => c.id === 'broken-aria-references');
    expect(check?.status).toBe('pass');
    expect(check?.message).toContain('All 3');
  });

  it('fails and lists the missing IDs when a reference does not resolve', async () => {
    const checks = await runAccessibilityChecks(
      makeContext(
        'https://example.com/',
        page(`
          <input id="email" aria-describedby="email-hint email-error" />
          <p id="email-hint">We never share it.</p>
          <div role="dialog" aria-labelledby="dialog-title"></div>
          <a href="/x" aria-labelledby="dialog-title"></a>
        `),
      ),
    );
    const check = checks.find((c) => c.id === 'broken-aria-references');
    expect(check?.status).toBe('fail');
    expect(check?.message).toContain('Found 3');
    expect(check?.message).toContain('email-error, dialog-title');
    expect(check?.message).not.toContain('email-hint,');
    expect(check?.message).toContain('<input aria-describedby="email-hint email-error">');
    expect(check?.recommendation).toBeTruthy();
    expect(check?.details?.missingIds).toEqual(['email-error', 'dialog-title']);
  });

  it('reports info when the document has no aria-labelledby or aria-describedby', async () => {
    const checks = await runAccessibilityChecks(
      makeContext('https://example.com/', page('<p id="intro">Hello</p><div aria-labelledby="   "></div>')),
    );
    const check = checks.find((c) => c.id === 'broken-aria-references');
    expect(check?.status).toBe('info');
    expect(check?.weight).toBe(0);
  });
});
