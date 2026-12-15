/**
 * Supported audit categories in pageprobe.
 */
export type AuditCategory =
  | 'security'
  | 'seo'
  | 'social'
  | 'accessibility'
  | 'links'
  | 'performance';

/**
 * Result status of an individual audit check.
 */
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';

/**
 * Overall or per-category letter grade.
 */
export type LetterGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

/**
 * Output of a single audit check.
 */
export interface CheckResult {
  id: string;
  category: AuditCategory;
  title: string;
  status: CheckStatus;
  weight: number;
  message: string;
  recommendation?: string;
  details?: Record<string, unknown>;
}

/**
 * Aggregated result for a single audit category.
 */
export interface CategoryResult {
  category: AuditCategory;
  label: string;
  score: number;
  grade: LetterGrade;
  checks: CheckResult[];
}

/**
 * Single HTTP redirect hop encountered while fetching the target URL.
 */
export interface RedirectHop {
  url: string;
  status: number;
  location: string;
}

/**
 * Configuration options for running a page audit.
 */
export interface AuditOptions {
  /** Per-request HTTP timeout in milliseconds (default: 10000). */
  timeoutMs?: number;
  /** Maximum unique page links to validate (default: 30). */
  maxLinks?: number;
  /** Maximum concurrent HTTP requests for link checks (default: 6). */
  concurrency?: number;
  /** Custom User-Agent header sent with requests. */
  userAgent?: string;
  /** Custom HTTP headers sent to same-origin requests (e.g., staging auth tokens). */
  headers?: Record<string, string>;
  /** Restrict the audit to specific categories. */
  categories?: AuditCategory[];
  /** Exclude specific categories from the audit. */
  skipCategories?: AuditCategory[];
  /** Exclude specific check IDs before computing scores. */
  ignoreChecks?: string[];
  /** Indicates this URL was discovered from a sitemap (enables sitemap consistency checks). */
  inSitemap?: boolean;
  /** Custom fetch implementation (useful for testing or custom transports). */
  fetchImpl?: typeof fetch;
}

/**
 * Project configuration loaded from `pageprobe.config.json`.
 */
export interface PageprobeConfig {
  minScore?: number;
  failOn?: 'fail' | 'warn';
  categories?: AuditCategory[];
  skipCategories?: AuditCategory[];
  ignoreChecks?: string[];
  maxLinks?: number;
  maxPages?: number;
  timeoutMs?: number;
  concurrency?: number;
  userAgent?: string;
  headers?: Record<string, string>;
}

/**
 * Options for auditing an explicit list of URLs.
 */
export interface MultiPageAuditOptions extends AuditOptions {
  /** Maximum pages to audit concurrently (default: 3). */
  pageConcurrency?: number;
  /** Label describing the batch source in reports. */
  sourceLabel?: string;
}

/**
 * Configuration options for multi-page sitemap auditing.
 */
export interface SitemapAuditOptions extends AuditOptions {
  /** Maximum number of sitemap pages to audit (default: 10). */
  maxPages?: number;
  /** Maximum pages to audit concurrently (default: 3). */
  pageConcurrency?: number;
}

/**
 * Complete audit report returned by `auditUrl`.
 */
export interface AuditReport {
  version: string;
  inputUrl: string;
  finalUrl: string;
  auditedAt: string;
  durationMs: number;
  httpStatus: number;
  ttfbMs: number;
  htmlBytes: number;
  redirects: RedirectHop[];
  score: number;
  grade: LetterGrade;
  summary: {
    pass: number;
    warn: number;
    fail: number;
    info: number;
    total: number;
  };
  categories: CategoryResult[];
}

/**
 * Aggregated multi-page audit report returned by `auditSitemap`.
 */
export interface SitemapAuditReport {
  version: string;
  sitemapUrl: string;
  auditedAt: string;
  durationMs: number;
  totalUrlsFound: number;
  auditedPages: number;
  averageScore: number;
  grade: LetterGrade;
  summary: {
    pass: number;
    warn: number;
    fail: number;
    info: number;
    total: number;
  };
  pages: AuditReport[];
}
