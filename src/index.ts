export { ALL_CATEGORIES, PACKAGE_VERSION, auditSitemap, auditUrl, auditUrls } from './auditor.js';
export { DEFAULT_CONFIG_FILE, loadConfig } from './config.js';
export { filterHeadersForOrigin, normalizeUrl } from './fetcher.js';
export { decodeHtmlEntities, parseHtml } from './html.js';
export type {
  HtmlAnchor,
  HtmlButton,
  HtmlFormControl,
  HtmlHeading,
  HtmlImage,
  HtmlLinkTag,
  HtmlMetaTag,
  HtmlScript,
  HtmlTabindexElement,
  ParsedHtml,
} from './html.js';
export { formatHtmlReport, formatSitemapHtmlReport } from './reporters/html.js';
export { formatJsonReport, formatSitemapJsonReport } from './reporters/json.js';
export { formatMarkdownReport, formatSitemapMarkdownReport } from './reporters/markdown.js';
export {
  formatSitemapTerminalReport,
  formatTerminalReport,
} from './reporters/terminal.js';
export type { TerminalReporterOptions } from './reporters/terminal.js';
export {
  CATEGORY_LABELS,
  CATEGORY_WEIGHTS,
  calculateOverallScore,
  scoreCategory,
  scoreToGrade,
} from './scoring.js';
export {
  AI_CRAWLERS,
  evaluateRobotsForAgent,
  matchesRobotsPattern,
  parseRobotsTxt,
  summarizeAiCrawlers,
} from './robots.js';
export type {
  AiCrawlerDecision,
  ParsedRobotsTxt,
  RobotsDecision,
  RobotsGroup,
  RobotsRule,
} from './robots.js';
export { discoverSitemapUrls, parseSitemapXml } from './sitemap.js';
export type { ParsedSitemap } from './sitemap.js';
export type {
  AuditCategory,
  AuditOptions,
  AuditReport,
  CategoryResult,
  CheckResult,
  CheckStatus,
  LetterGrade,
  MultiPageAuditOptions,
  PageprobeConfig,
  RedirectHop,
  SitemapAuditOptions,
  SitemapAuditReport,
} from './types.js';
