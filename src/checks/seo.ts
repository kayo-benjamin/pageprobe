import { fetchResource, mapWithConcurrency } from '../fetcher.js';
import {
  type ParsedRobotsTxt,
  evaluateRobotsForAgent,
  parseRobotsTxt,
  summarizeAiCrawlers,
} from '../robots.js';
import { parseSitemapXml } from '../sitemap.js';
import type { CheckResult } from '../types.js';
import type { AuditContext } from './context.js';

const MAX_ASSET_XROBOTS_CHECKS = 10;

function normalizeComparableUrl(raw: string, base: string): string | null {
  try {
    const parsed = new URL(raw, base);
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

function detectNoindex(ctx: AuditContext): { hasNoindex: boolean; sources: string[] } {
  const sources: string[] = [];

  const xRobots = ctx.page.headers.get('x-robots-tag');
  if (xRobots && /\b(noindex|none)\b/i.test(xRobots)) {
    sources.push(`X-Robots-Tag: ${xRobots}`);
  }

  for (const meta of ctx.parsed.metas) {
    if (
      (meta.name === 'robots' || meta.name === 'googlebot') &&
      meta.content &&
      /\b(noindex|none)\b/i.test(meta.content)
    ) {
      sources.push(`<meta name="${meta.name}" content="${meta.content}">`);
    }
  }

  return { hasNoindex: sources.length > 0, sources };
}

function collectNonHtmlAssets(ctx: AuditContext): Array<{ url: string; kind: 'pdf' | 'image' }> {
  const assets: Array<{ url: string; kind: 'pdf' | 'image' }> = [];
  const seen = new Set<string>();
  const base = ctx.url.toString();

  const add = (raw: string | undefined, kind: 'pdf' | 'image'): void => {
    if (!raw || assets.length >= MAX_ASSET_XROBOTS_CHECKS) return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return;
    try {
      const resolved = new URL(trimmed, base);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
      resolved.hash = '';
      const key = resolved.toString();
      if (!seen.has(key)) {
        seen.add(key);
        assets.push({ url: key, kind });
      }
    } catch {
      // Ignore invalid URLs
    }
  };

  for (const anchor of ctx.parsed.anchors) {
    if (!anchor.href) continue;
    try {
      const resolved = new URL(anchor.href, base);
      if (resolved.pathname.toLowerCase().endsWith('.pdf')) {
        add(resolved.toString(), 'pdf');
      }
    } catch {
      // Ignore invalid URLs
    }
  }

  const ogImage = ctx.parsed.metas.find(
    (m) => m.property === 'og:image' || m.name === 'og:image',
  )?.content;
  add(ogImage, 'image');

  for (const img of ctx.parsed.images) {
    add(img.src, 'image');
  }

  return assets;
}

/**
 * Runs on-page and technical SEO checks (title, description, canonical, H1, robots.txt,
 * AI crawlers, sitemap consistency, X-Robots-Tag on PDFs/images, and JSON-LD).
 */
export async function runSeoChecks(ctx: AuditContext): Promise<CheckResult[]> {
  const { url, parsed, options, page } = ctx;
  const checks: CheckResult[] = [];

  // 1. <title> tag
  const title = parsed.title?.trim() ?? '';
  if (!title) {
    checks.push({
      id: 'title-tag',
      category: 'seo',
      title: 'Title Tag',
      status: 'fail',
      weight: 20,
      message: 'Missing or empty <title> tag.',
      recommendation: 'Add a unique, descriptive <title> between 15 and 65 characters.',
    });
  } else if (title.length < 15 || title.length > 65) {
    checks.push({
      id: 'title-tag',
      category: 'seo',
      title: 'Title Tag',
      status: 'warn',
      weight: 20,
      message: `<title> length is ${title.length} chars (recommended: 15-65).`,
      recommendation: 'Keep the <title> concise and descriptive (15-65 characters) to avoid SERP truncation.',
      details: { length: title.length, title },
    });
  } else {
    checks.push({
      id: 'title-tag',
      category: 'seo',
      title: 'Title Tag',
      status: 'pass',
      weight: 20,
      message: `<title> is well-sized (${title.length} chars).`,
      details: { length: title.length, title },
    });
  }

  // 2. Meta description
  const description =
    parsed.metas.find((m) => m.name === 'description')?.content?.trim() ?? '';
  if (!description) {
    checks.push({
      id: 'meta-description',
      category: 'seo',
      title: 'Meta Description',
      status: 'fail',
      weight: 18,
      message: 'Missing <meta name="description"> tag.',
      recommendation: 'Add a compelling meta description between 50 and 165 characters.',
    });
  } else if (description.length < 50 || description.length > 165) {
    checks.push({
      id: 'meta-description',
      category: 'seo',
      title: 'Meta Description',
      status: 'warn',
      weight: 18,
      message: `Meta description length is ${description.length} chars (recommended: 50-165).`,
      recommendation: 'Adjust meta description length to 50-165 characters for optimal search snippets.',
      details: { length: description.length },
    });
  } else {
    checks.push({
      id: 'meta-description',
      category: 'seo',
      title: 'Meta Description',
      status: 'pass',
      weight: 18,
      message: `Meta description is well-sized (${description.length} chars).`,
      details: { length: description.length },
    });
  }

  // 3. Canonical link: present, and pointing at this page's final URL
  const canonical = parsed.links.find((l) => l.rel.split(/\s+/).includes('canonical'));
  if (canonical?.href?.trim()) {
    const normalizePath = (pathname: string): string =>
      pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    let resolved: URL | undefined;
    try {
      resolved = new URL(canonical.href.trim(), url);
    } catch {
      resolved = undefined;
    }
    if (!resolved || (resolved.protocol !== 'http:' && resolved.protocol !== 'https:')) {
      checks.push({
        id: 'canonical-link',
        category: 'seo',
        title: 'Canonical URL',
        status: 'warn',
        weight: 12,
        message: `Canonical link is not a valid http(s) URL (${canonical.href}).`,
        recommendation:
          'Set <link rel="canonical"> to the absolute http(s) URL of the preferred version of this page.',
        details: { canonical: canonical.href, finalUrl: url.toString() },
      });
    } else if (
      resolved.origin === url.origin &&
      normalizePath(resolved.pathname) === normalizePath(url.pathname) &&
      resolved.search === url.search
    ) {
      checks.push({
        id: 'canonical-link',
        category: 'seo',
        title: 'Canonical URL',
        status: 'pass',
        weight: 12,
        message: `Canonical link matches the final URL (${resolved.toString()}).`,
        details: { canonical: resolved.toString(), finalUrl: url.toString() },
      });
    } else {
      checks.push({
        id: 'canonical-link',
        category: 'seo',
        title: 'Canonical URL',
        status: 'warn',
        weight: 12,
        message: `Canonical link points to ${resolved.toString()}, which differs from the final URL ${url.toString()}.`,
        recommendation:
          'Point the canonical at the preferred URL for this page, or remove it if this page should be indexed as-is. A canonical to another origin or path tells search engines to index that URL instead.',
        details: { canonical: resolved.toString(), finalUrl: url.toString() },
      });
    }
  } else {
    checks.push({
      id: 'canonical-link',
      category: 'seo',
      title: 'Canonical URL',
      status: 'warn',
      weight: 12,
      message: 'Missing <link rel="canonical"> tag.',
      recommendation: 'Add <link rel="canonical" href="..."> to prevent duplicate-content indexing issues.',
    });
  }

  // 4. H1 heading
  const nonEmptyH1s = parsed.headings.filter((h) => h.level === 1 && h.text.trim().length > 0);
  if (nonEmptyH1s.length === 0) {
    checks.push({
      id: 'h1-heading',
      category: 'seo',
      title: 'Primary H1 Heading',
      status: 'fail',
      weight: 15,
      message: 'No non-empty <h1> heading found.',
      recommendation: 'Include a single clear <h1> describing the main topic of the page.',
    });
  } else if (nonEmptyH1s.length > 1) {
    checks.push({
      id: 'h1-heading',
      category: 'seo',
      title: 'Primary H1 Heading',
      status: 'warn',
      weight: 15,
      message: `Found ${nonEmptyH1s.length} <h1> headings (recommended: 1).`,
      recommendation: 'Prefer a single primary <h1> and use <h2>-<h6> for subsections.',
    });
  } else {
    checks.push({
      id: 'h1-heading',
      category: 'seo',
      title: 'Primary H1 Heading',
      status: 'pass',
      weight: 15,
      message: 'Single non-empty <h1> heading present.',
    });
  }

  // 5. robots.txt + 6. sitemap.xml
  const robotsUrl = new URL('/robots.txt', url.origin).toString();
  const robotsRes = await fetchResource(robotsUrl, {
    ...options,
    needBody: true,
    allowedOrigin: url.origin,
  });

  let discoveredSitemaps: string[] = [];
  let parsedRobots: ParsedRobotsTxt | null = null;
  if (robotsRes.status >= 200 && robotsRes.status < 300 && robotsRes.body !== undefined) {
    parsedRobots = parseRobotsTxt(robotsRes.body);
    discoveredSitemaps = parsedRobots.sitemapUrls;
    if (parsedRobots.blocksAll) {
      checks.push({
        id: 'robots-txt',
        category: 'seo',
        title: 'robots.txt',
        status: 'fail',
        weight: 15,
        message: 'robots.txt blocks all crawlers (User-agent: * / Disallow: /).',
        recommendation: 'Update robots.txt if this site is meant to be indexed by search engines.',
      });
    } else {
      checks.push({
        id: 'robots-txt',
        category: 'seo',
        title: 'robots.txt',
        status: 'pass',
        weight: 15,
        message: 'robots.txt is accessible and permits crawling.',
      });
    }

    // AI crawlers policy summary (GPTBot, ClaudeBot, PerplexityBot, Google-Extended)
    const pathWithQuery = `${url.pathname}${url.search}`;
    const aiDecisions = summarizeAiCrawlers(parsedRobots, pathWithQuery);
    const summaryParts = aiDecisions.map((d) => {
      const verdict = d.allowed ? 'allowed' : `blocked (${d.matchedRule ?? 'Disallow'})`;
      return d.agent === 'Google-Extended'
        ? `${d.agent}: ${verdict} [robots.txt token only, not a log User-Agent]`
        : `${d.agent}: ${verdict}`;
    });
    checks.push({
      id: 'ai-crawlers-robots',
      category: 'seo',
      title: 'AI Crawler Policy (robots.txt)',
      status: 'info',
      weight: 0,
      message: summaryParts.join(' · '),
      details: { path: pathWithQuery, crawlers: aiDecisions },
    });
  } else {
    checks.push({
      id: 'robots-txt',
      category: 'seo',
      title: 'robots.txt',
      status: 'warn',
      weight: 15,
      message: `robots.txt not found (status ${robotsRes.status || 'network error'}).`,
      recommendation: 'Add a /robots.txt file at your domain root referencing your sitemap.',
    });
  }

  const sitemapTarget = discoveredSitemaps[0]
    ? new URL(discoveredSitemaps[0], url.origin).toString()
    : new URL('/sitemap.xml', url.origin).toString();
  const sitemapRes = await fetchResource(sitemapTarget, {
    ...options,
    needBody: true,
    allowedOrigin: url.origin,
  });

  let sitemapUrlsSet = new Set<string>();
  if (
    sitemapRes.status >= 200 &&
    sitemapRes.status < 300 &&
    sitemapRes.body &&
    /<(urlset|sitemapindex)\b/i.test(sitemapRes.body)
  ) {
    const parsedSm = parseSitemapXml(sitemapRes.body);
    sitemapUrlsSet = new Set(
      parsedSm.urls
        .map((u) => normalizeComparableUrl(u, sitemapTarget))
        .filter((u): u is string => Boolean(u)),
    );
    checks.push({
      id: 'sitemap-xml',
      category: 'seo',
      title: 'XML Sitemap',
      status: 'pass',
      weight: 12,
      message: `Valid XML sitemap found at ${sitemapTarget}.`,
    });
  } else {
    checks.push({
      id: 'sitemap-xml',
      category: 'seo',
      title: 'XML Sitemap',
      status: 'warn',
      weight: 12,
      message: `Valid XML sitemap not found at ${sitemapTarget}.`,
      recommendation: 'Publish a valid /sitemap.xml and declare it in robots.txt.',
    });
  }

  // Cross-check sitemap URL consistency: 200 OK, not Disallowed in robots.txt, no noindex, self-canonical
  const normalizedFinal = normalizeComparableUrl(page.finalUrl, page.finalUrl) ?? page.finalUrl;
  const normalizedInput = normalizeComparableUrl(ctx.inputUrl, ctx.inputUrl) ?? ctx.inputUrl;
  const inputIsInSitemap = Boolean(options.inSitemap) || sitemapUrlsSet.has(normalizedInput);
  const isListedInSitemap = inputIsInSitemap || sitemapUrlsSet.has(normalizedFinal);

  if (isListedInSitemap) {
    const contradictions: string[] = [];

    if (page.status !== 200) {
      contradictions.push(`returns HTTP ${page.status} instead of 200`);
    }
    if (inputIsInSitemap && page.redirects.length > 0) {
      contradictions.push(`redirects (${page.redirects.length} hop(s) -> ${page.finalUrl})`);
    }

    if (parsedRobots) {
      const pathWithQuery = `${url.pathname}${url.search}`;
      const starDecision = evaluateRobotsForAgent(parsedRobots, '*', pathWithQuery);
      const googleDecision = evaluateRobotsForAgent(parsedRobots, 'Googlebot', pathWithQuery);
      if (!googleDecision.allowed) {
        contradictions.push(
          `blocked by robots.txt for Googlebot (${googleDecision.matchedRule ?? 'Disallow'})`,
        );
      } else if (!starDecision.allowed) {
        contradictions.push(
          `blocked by robots.txt for * (${starDecision.matchedRule ?? 'Disallow'})`,
        );
      }
    }

    const noindex = detectNoindex(ctx);
    if (noindex.hasNoindex) {
      contradictions.push(`marked noindex (${noindex.sources.join(', ')})`);
    }

    const canonicalHref = canonical?.href?.trim();
    let missingSelfCanonical = false;
    if (canonicalHref) {
      const resolvedCanonical = normalizeComparableUrl(canonicalHref, page.finalUrl);
      if (!resolvedCanonical || resolvedCanonical !== normalizedFinal) {
        contradictions.push(
          `canonical points elsewhere (${resolvedCanonical ?? canonicalHref} != ${normalizedFinal})`,
        );
      }
    } else {
      missingSelfCanonical = true;
    }

    if (contradictions.length > 0) {
      checks.push({
        id: 'sitemap-consistency',
        category: 'seo',
        title: 'Sitemap Indexability Consistency',
        status: 'fail',
        weight: 15,
        message: `Contradictory signals for sitemap URL: ${contradictions.join('; ')}.`,
        recommendation:
          'Every URL in sitemap.xml should return HTTP 200 directly, be allowed in robots.txt, omit noindex, and self-canonicalize.',
        details: { url: normalizedFinal, contradictions },
      });
    } else if (missingSelfCanonical) {
      checks.push({
        id: 'sitemap-consistency',
        category: 'seo',
        title: 'Sitemap Indexability Consistency',
        status: 'warn',
        weight: 15,
        message:
          'Sitemap URL returns 200, is crawlable, and has no noindex, but is missing a self-referencing canonical tag.',
        recommendation: `Add <link rel="canonical" href="${normalizedFinal}"> to confirm self-canonicalization.`,
        details: { url: normalizedFinal },
      });
    } else {
      checks.push({
        id: 'sitemap-consistency',
        category: 'seo',
        title: 'Sitemap Indexability Consistency',
        status: 'pass',
        weight: 15,
        message:
          'Sitemap URL is consistent: HTTP 200, allowed in robots.txt, no noindex, and self-referencing canonical.',
        details: { url: normalizedFinal },
      });
    }
  }

  // 7. JSON-LD Structured Data
  const jsonLdScripts = parsed.scripts.filter(
    (s) => s.type?.toLowerCase().trim() === 'application/ld+json',
  );
  if (jsonLdScripts.length === 0) {
    checks.push({
      id: 'structured-data',
      category: 'seo',
      title: 'Structured Data (JSON-LD)',
      status: 'info',
      weight: 0,
      message: 'No <script type="application/ld+json"> blocks found.',
      recommendation: 'Consider adding Schema.org JSON-LD markup for richer search results.',
    });
  } else {
    let invalidCount = 0;
    for (const script of jsonLdScripts) {
      try {
        JSON.parse(script.textContent);
      } catch {
        invalidCount++;
      }
    }

    if (invalidCount > 0) {
      checks.push({
        id: 'structured-data',
        category: 'seo',
        title: 'Structured Data (JSON-LD)',
        status: 'fail',
        weight: 10,
        message: `${invalidCount} of ${jsonLdScripts.length} JSON-LD script(s) contain invalid JSON.`,
        recommendation: 'Fix syntax errors in your <script type="application/ld+json"> blocks.',
      });
    } else {
      checks.push({
        id: 'structured-data',
        category: 'seo',
        title: 'Structured Data (JSON-LD)',
        status: 'pass',
        weight: 10,
        message: `Found ${jsonLdScripts.length} valid JSON-LD structured data block(s).`,
      });
    }
  }

  // 8. Client-side rendered (SPA) shell advisory
  const hasJsBundle = parsed.scripts.some(
    (s) => Boolean(s.src) || s.type?.toLowerCase().trim() === 'module',
  );
  if (
    parsed.bodyTextLength < 80 &&
    hasJsBundle &&
    (parsed.hasSpaMountRoot || parsed.headings.length === 0)
  ) {
    checks.push({
      id: 'csr-shell',
      category: 'seo',
      title: 'Client-Side Rendering (SPA Shell)',
      status: 'info',
      weight: 0,
      message: `Minimal initial HTML detected (${parsed.bodyTextLength} chars of body text) with JS bundle scripts — page likely renders on the client. Static checks (H1, landmarks, links) may not reflect JS-rendered DOM.`,
      recommendation:
        'Consider SSR, SSG, or prerendering for public pages that depend on search engine indexing and social previews.',
    });
  }

  // 9. X-Robots-Tag header on non-HTML assets (PDFs and images)
  const nonHtmlAssets = collectNonHtmlAssets(ctx);
  if (nonHtmlAssets.length === 0) {
    checks.push({
      id: 'asset-x-robots-tag',
      category: 'seo',
      title: 'X-Robots-Tag on PDFs & Images',
      status: 'info',
      weight: 0,
      message: 'No PDF links or image assets found to inspect for X-Robots-Tag headers.',
    });
  } else {
    const assetChecks = await mapWithConcurrency(
      nonHtmlAssets,
      options.concurrency ?? 6,
      async (asset) => {
        const res = await fetchResource(asset.url, {
          ...options,
          needBody: false,
          allowedOrigin: url.origin,
        });
        return {
          ...asset,
          status: res.status,
          xRobotsTag: res.headers.get('x-robots-tag')?.trim() || undefined,
        };
      },
    );

    const blockingAssets = assetChecks.filter(
      (a) => a.xRobotsTag && /\b(noindex|none|noimageindex)\b/i.test(a.xRobotsTag),
    );
    const taggedAssets = assetChecks.filter((a) => Boolean(a.xRobotsTag));

    if (blockingAssets.length > 0) {
      checks.push({
        id: 'asset-x-robots-tag',
        category: 'seo',
        title: 'X-Robots-Tag on PDFs & Images',
        status: 'warn',
        weight: 8,
        message: `${blockingAssets.length} of ${assetChecks.length} PDF/image asset(s) send a blocking X-Robots-Tag header (${blockingAssets.map((a) => `${a.kind}: ${a.xRobotsTag}`).slice(0, 3).join('; ')}).`,
        recommendation:
          'Verify whether X-Robots-Tag (noindex/noimageindex) on these PDFs or images is intentional before deploying.',
        details: { checked: assetChecks.length, blocked: blockingAssets },
      });
    } else if (taggedAssets.length > 0) {
      checks.push({
        id: 'asset-x-robots-tag',
        category: 'seo',
        title: 'X-Robots-Tag on PDFs & Images',
        status: 'info',
        weight: 0,
        message: `Inspected ${assetChecks.length} PDF/image asset(s); ${taggedAssets.length} returned non-blocking X-Robots-Tag directives.`,
        details: { checked: assetChecks.length, tagged: taggedAssets },
      });
    } else {
      checks.push({
        id: 'asset-x-robots-tag',
        category: 'seo',
        title: 'X-Robots-Tag on PDFs & Images',
        status: 'pass',
        weight: 8,
        message: `Inspected ${assetChecks.length} PDF/image asset(s); no blocking X-Robots-Tag headers detected.`,
        details: { checked: assetChecks.length },
      });
    }
  }

  return checks;
}
