import { describe, expect, it } from 'vitest';
import { auditUrl } from '../src/auditor.js';
import { formatHtmlReport } from '../src/reporters/html.js';
import { formatMarkdownReport } from '../src/reporters/markdown.js';
import { formatTerminalReport } from '../src/reporters/terminal.js';

describe('v0.4.0 SEO & Accessibility enhancements', () => {
  it('flags contradictory sitemap URL signals (Disallow, noindex, canonical mismatch)', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const target = String(input);
      if (target === 'https://example.com/robots.txt') {
        return new Response(
          'User-agent: *\nDisallow: /blocked-page\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: https://example.com/sitemap.xml\n',
          { status: 200 },
        );
      }
      if (target === 'https://example.com/sitemap.xml') {
        return new Response(
          '<urlset><url><loc>https://example.com/blocked-page</loc></url></urlset>',
          { status: 200 },
        );
      }
      if (target === 'https://example.com/blocked-page') {
        return new Response(
          `<html lang="en">
            <head>
              <title>Contradictory Sitemap Page Title</title>
              <meta name="description" content="A page listed in sitemap.xml that contradicts robots.txt, X-Robots-Tag, and canonical.">
              <meta name="robots" content="noindex, follow">
              <link rel="canonical" href="https://example.com/other-page">
            </head>
            <body><main><h1>Blocked Page</h1></main></body>
          </html>`,
          {
            status: 200,
            headers: {
              'content-type': 'text/html',
              'x-robots-tag': 'noindex',
            },
          },
        );
      }
      return new Response('', { status: 404 });
    };

    const report = await auditUrl('https://example.com/blocked-page', {
      categories: ['seo'],
      fetchImpl: mockFetch,
    });

    const seoChecks = report.categories[0]!.checks;
    const consistency = seoChecks.find((c) => c.id === 'sitemap-consistency');
    expect(consistency?.status).toBe('fail');
    expect(consistency?.message).toContain('blocked by robots.txt');
    expect(consistency?.message).toContain('marked noindex');
    expect(consistency?.message).toContain('canonical points elsewhere');

    const aiCheck = seoChecks.find((c) => c.id === 'ai-crawlers-robots');
    expect(aiCheck?.status).toBe('info');
    expect(aiCheck?.message).toContain('GPTBot: blocked');
    expect(aiCheck?.message).toContain('Google-Extended:');
    expect(aiCheck?.message).toContain('robots.txt token only');
  });

  it('detects blocking X-Robots-Tag headers on PDFs and images', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const target = String(input);
      if (target === 'https://example.com/') {
        return new Response(
          `<html lang="en">
            <head>
              <title>Assets X-Robots-Tag Test Page</title>
              <meta name="description" content="Tests X-Robots-Tag header detection on linked PDFs and embedded images.">
            </head>
            <body>
              <main>
                <h1>Docs</h1>
                <a href="/brochure.pdf">Download PDF</a>
                <img src="/hero.png" alt="Hero" width="800" height="400">
              </main>
            </body>
          </html>`,
          { status: 200, headers: { 'content-type': 'text/html' } },
        );
      }
      if (target === 'https://example.com/brochure.pdf') {
        return new Response('', {
          status: 200,
          headers: { 'content-type': 'application/pdf', 'x-robots-tag': 'noindex, nofollow' },
        });
      }
      if (target === 'https://example.com/hero.png') {
        return new Response('', {
          status: 200,
          headers: { 'content-type': 'image/png', 'x-robots-tag': 'noimageindex' },
        });
      }
      return new Response('', { status: 404 });
    };

    const report = await auditUrl('https://example.com/', {
      categories: ['seo'],
      fetchImpl: mockFetch,
    });

    const assetCheck = report.categories[0]!.checks.find((c) => c.id === 'asset-x-robots-tag');
    expect(assetCheck?.status).toBe('warn');
    expect(assetCheck?.message).toContain('2 of 2 PDF/image asset(s)');
    expect(assetCheck?.message).toContain('noindex');
  });

  it('discloses automated server-HTML vs manual accessibility testing scope in all reporters', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        '<html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main><h1>Hello</h1></main></body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      );

    const report = await auditUrl('https://example.com/', {
      categories: ['accessibility'],
      fetchImpl: mockFetch,
    });

    const scopeCheck = report.categories[0]!.checks.find((c) => c.id === 'a11y-manual-scope');
    expect(scopeCheck?.status).toBe('info');
    expect(scopeCheck?.message).toContain('keyboard focus order');

    const term = formatTerminalReport(report, { noColor: true });
    expect(term).toContain('Accessibility Scope Note');
    expect(term).toContain('keyboard focus order');

    const md = formatMarkdownReport(report);
    expect(md).toContain('## Accessibility Audit Scope');
    expect(md).toContain('Still requires manual verification');

    const html = formatHtmlReport(report);
    expect(html).toContain('Accessibility Audit Scope');
    expect(html).toContain('Requires manual testing:');
  });
});
