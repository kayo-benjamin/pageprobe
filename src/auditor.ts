import { runAccessibilityChecks } from './checks/accessibility.js';
import type { AuditContext } from './checks/context.js';
import { runLinksChecks } from './checks/links.js';
import { runPerformanceChecks } from './checks/performance.js';
import { runSecurityChecks } from './checks/security.js';
import { runSeoChecks } from './checks/seo.js';
import { runSocialChecks } from './checks/social.js';
import { fetchPage, mapWithConcurrency, normalizeUrl } from './fetcher.js';
import { parseHtml } from './html.js';
import {
  CATEGORY_LABELS,
  calculateOverallScore,
  scoreCategory,
  scoreToGrade,
} from './scoring.js';
import { discoverSitemapUrls } from './sitemap.js';
import type {
  AuditCategory,
  AuditOptions,
  AuditReport,
  CategoryResult,
  CheckResult,
  MultiPageAuditOptions,
  SitemapAuditOptions,
  SitemapAuditReport,
} from './types.js';

export const PACKAGE_VERSION = '0.4.0';

export const ALL_CATEGORIES: AuditCategory[] = [
  'security',
  'seo',
  'social',
  'accessibility',
  'links',
  'performance',
];

const SUITE_RUNNERS: Record<AuditCategory, (ctx: AuditContext) => Promise<CheckResult[]>> = {
  security: runSecurityChecks,
  seo: runSeoChecks,
  social: runSocialChecks,
  accessibility: runAccessibilityChecks,
  links: runLinksChecks,
  performance: runPerformanceChecks,
};

function resolveSelectedCategories(options: AuditOptions): AuditCategory[] {
  const base = options.categories?.length ? options.categories : ALL_CATEGORIES;
  const skip = new Set(options.skipCategories ?? []);
  const selected = base.filter((cat, index) => !skip.has(cat) && base.indexOf(cat) === index);
  if (selected.length === 0) {
    throw new Error('No audit categories selected after applying filters.');
  }
  return selected;
}

/**
 * Audits a URL across Security, SEO, Social, Accessibility, Links, and Performance,
 * returning a structured report with per-category scores, overall grade, and recommendations.
 */
export async function auditUrl(inputUrl: string, options: AuditOptions = {}): Promise<AuditReport> {
  const startedAt = performance.now();
  const normalizedUrl = normalizeUrl(inputUrl);
  const selectedCategories = resolveSelectedCategories(options);
  const ignoredChecks = new Set(options.ignoreChecks ?? []);

  const page = await fetchPage(normalizedUrl, options);
  const finalUrlObj = new URL(page.finalUrl);
  const parsed = parseHtml(page.body);

  const ctx: AuditContext = {
    inputUrl: normalizedUrl,
    page,
    url: finalUrlObj,
    parsed,
    options,
  };

  const categories: CategoryResult[] = await Promise.all(
    selectedCategories.map(async (category) => {
      const rawChecks = await SUITE_RUNNERS[category](ctx);
      const checks =
        ignoredChecks.size > 0
          ? rawChecks.filter((c) => !ignoredChecks.has(c.id))
          : rawChecks;
      const score = scoreCategory(checks);
      return {
        category,
        label: CATEGORY_LABELS[category],
        score,
        grade: scoreToGrade(score),
        checks,
      };
    }),
  );

  let pass = 0;
  let warn = 0;
  let fail = 0;
  let info = 0;

  for (const cat of categories) {
    for (const check of cat.checks) {
      if (check.status === 'pass') pass++;
      else if (check.status === 'warn') warn++;
      else if (check.status === 'fail') fail++;
      else info++;
    }
  }

  const score = calculateOverallScore(categories);
  const durationMs = Math.round(performance.now() - startedAt);

  return {
    version: PACKAGE_VERSION,
    inputUrl: normalizedUrl,
    finalUrl: page.finalUrl,
    auditedAt: new Date().toISOString(),
    durationMs,
    httpStatus: page.status,
    ttfbMs: page.ttfbMs,
    htmlBytes: page.bytes,
    redirects: page.redirects,
    score,
    grade: scoreToGrade(score),
    summary: {
      pass,
      warn,
      fail,
      info,
      total: pass + warn + fail + info,
    },
    categories,
  };
}

/**
 * Audits an explicit list of URLs concurrently and returns an aggregated multi-page report.
 */
export async function auditUrls(
  urls: string[],
  options: MultiPageAuditOptions = {},
): Promise<SitemapAuditReport> {
  const startedAt = performance.now();
  const pageConcurrency = options.pageConcurrency ?? 3;

  const uniqueNormalized: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const normalized = normalizeUrl(raw);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      uniqueNormalized.push(normalized);
    }
  }

  if (uniqueNormalized.length === 0) {
    throw new Error('At least one URL is required.');
  }

  const pages = await mapWithConcurrency(uniqueNormalized, pageConcurrency, async (target) =>
    auditUrl(target, options),
  );

  let pass = 0;
  let warn = 0;
  let fail = 0;
  let info = 0;
  let scoreSum = 0;

  for (const page of pages) {
    scoreSum += page.score;
    pass += page.summary.pass;
    warn += page.summary.warn;
    fail += page.summary.fail;
    info += page.summary.info;
  }

  const averageScore = pages.length > 0 ? Math.round(scoreSum / pages.length) : 100;
  const durationMs = Math.round(performance.now() - startedAt);

  return {
    version: PACKAGE_VERSION,
    sitemapUrl: options.sourceLabel ?? `${uniqueNormalized.length} URL(s)`,
    auditedAt: new Date().toISOString(),
    durationMs,
    totalUrlsFound: uniqueNormalized.length,
    auditedPages: pages.length,
    averageScore,
    grade: scoreToGrade(averageScore),
    summary: {
      pass,
      warn,
      fail,
      info,
      total: pass + warn + fail + info,
    },
    pages,
  };
}

/**
 * Discovers URLs from a site's sitemap and audits up to `maxPages` concurrently.
 */
export async function auditSitemap(
  siteOrSitemapUrl: string,
  options: SitemapAuditOptions = {},
): Promise<SitemapAuditReport> {
  const startedAt = performance.now();
  const maxPages = options.maxPages ?? 10;

  const { sitemapUrl, urls } = await discoverSitemapUrls(siteOrSitemapUrl, {
    ...options,
    maxPages,
  });

  const report = await auditUrls(urls.slice(0, maxPages), {
    ...options,
    inSitemap: true,
    sourceLabel: sitemapUrl,
  });

  return {
    ...report,
    totalUrlsFound: urls.length,
    durationMs: Math.round(performance.now() - startedAt),
  };
}
