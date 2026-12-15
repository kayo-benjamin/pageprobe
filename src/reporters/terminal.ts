import type { AuditReport, CheckStatus, SitemapAuditReport } from '../types.js';

export interface TerminalReporterOptions {
  noColor?: boolean;
}

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[34m';
const CYAN = '\x1b[36m';

function createPainter(enabled: boolean) {
  return (code: string, text: string): string => (enabled ? `${code}${text}${RESET}` : text);
}

function scoreColor(score: number): string {
  if (score >= 90) return GREEN;
  if (score >= 75) return YELLOW;
  return RED;
}

function statusBadge(status: CheckStatus, paint: (c: string, t: string) => string): string {
  switch (status) {
    case 'pass':
      return paint(GREEN, 'PASS');
    case 'warn':
      return paint(YELLOW, 'WARN');
    case 'fail':
      return paint(RED, 'FAIL');
    case 'info':
      return paint(CYAN, 'INFO');
  }
}

function renderBar(score: number, width = 20): string {
  const filled = Math.round((Math.max(0, Math.min(100, score)) / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

/**
 * Formats an AuditReport as an ANSI-styled terminal dashboard.
 */
export function formatTerminalReport(
  report: AuditReport,
  options: TerminalReporterOptions = {},
): string {
  const colorEnabled = !options.noColor && !process.env.NO_COLOR;
  const paint = createPainter(colorEnabled);
  const lines: string[] = [];

  lines.push('');
  lines.push(
    `${paint(BOLD + CYAN, 'pageprobe')} ${paint(DIM, `v${report.version}`)} — ${paint(BOLD, report.finalUrl)}`,
  );
  lines.push(
    paint(
      DIM,
      `HTTP ${report.httpStatus} · TTFB ${report.ttfbMs}ms · ${(report.htmlBytes / 1024).toFixed(1)} KB · Audited in ${report.durationMs}ms` +
        (report.redirects.length > 0 ? ` · ${report.redirects.length} redirect(s)` : ''),
    ),
  );
  lines.push('');

  const overallColor = scoreColor(report.score);
  lines.push(
    `  ${paint(BOLD, 'Overall Score:')} ${paint(BOLD + overallColor, `${report.score}/100 (${report.grade})`)}   ` +
      `${paint(GREEN, `${report.summary.pass} pass`)} · ` +
      `${paint(YELLOW, `${report.summary.warn} warn`)} · ` +
      `${paint(RED, `${report.summary.fail} fail`)} · ` +
      `${paint(CYAN, `${report.summary.info} info`)}`,
  );
  lines.push('');

  lines.push(paint(BOLD, 'Category Breakdown'));
  for (const cat of report.categories) {
    const label = cat.label.padEnd(18, ' ');
    const bar = paint(scoreColor(cat.score), renderBar(cat.score));
    const scoreStr = paint(BOLD + scoreColor(cat.score), `${String(cat.score).padStart(3, ' ')}/100 (${cat.grade})`);
    lines.push(`  ${label} ${bar} ${scoreStr}`);
  }
  lines.push('');

  const issues = report.categories.flatMap((cat) =>
    cat.checks
      .filter((c) => c.status === 'fail' || c.status === 'warn')
      .map((c) => ({ categoryLabel: cat.label, check: c })),
  );

  if (issues.length > 0) {
    lines.push(paint(BOLD, 'Actionable Findings'));
    for (const { categoryLabel, check } of issues) {
      lines.push(
        `  [${statusBadge(check.status, paint)}] ${paint(BOLD, check.title)} ${paint(DIM, `(${categoryLabel})`)}`,
      );
      lines.push(`         ${check.message}`);
      if (check.recommendation) {
        lines.push(`         ${paint(BLUE, 'Fix:')} ${check.recommendation}`);
      }
    }
    lines.push('');
  } else {
    lines.push(paint(GREEN + BOLD, '  No warnings or failures found! Ready to ship.'));
    lines.push('');
  }

  const passes = report.categories.flatMap((c) => c.checks.filter((k) => k.status === 'pass'));
  if (passes.length > 0) {
    lines.push(
      paint(
        DIM,
        `Passed (${passes.length}): ${passes.map((p) => p.id).join(', ')}`,
      ),
    );
    lines.push('');
  }

  const aiCrawlerCheck = report.categories
    .flatMap((c) => c.checks)
    .find((c) => c.id === 'ai-crawlers-robots');
  if (aiCrawlerCheck) {
    lines.push(paint(BOLD, 'AI Crawler Policy (robots.txt)'));
    lines.push(`  ${paint(CYAN, aiCrawlerCheck.message)}`);
    lines.push('');
  }

  if (report.categories.some((c) => c.category === 'accessibility')) {
    lines.push(paint(BOLD, 'Accessibility Scope Note'));
    lines.push(
      paint(
        DIM,
        '  Automated checks inspect server-delivered HTML only (no JS execution). Manual testing is still required for keyboard focus order, focus traps, rendered color contrast, screen-reader navigation, and dynamic ARIA states.',
      ),
    );
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Formats a SitemapAuditReport as an ANSI-styled terminal summary across audited pages.
 */
export function formatSitemapTerminalReport(
  report: SitemapAuditReport,
  options: TerminalReporterOptions = {},
): string {
  const colorEnabled = !options.noColor && !process.env.NO_COLOR;
  const paint = createPainter(colorEnabled);
  const lines: string[] = [];

  lines.push('');
  lines.push(
    `${paint(BOLD + CYAN, 'pageprobe')} ${paint(DIM, `v${report.version} (sitemap)`)} — ${paint(BOLD, report.sitemapUrl)}`,
  );
  lines.push(
    paint(
      DIM,
      `Audited ${report.auditedPages} of ${report.totalUrlsFound} URL(s) in ${report.durationMs}ms`,
    ),
  );
  lines.push('');

  const overallColor = scoreColor(report.averageScore);
  lines.push(
    `  ${paint(BOLD, 'Average Score:')} ${paint(BOLD + overallColor, `${report.averageScore}/100 (${report.grade})`)}   ` +
      `${paint(GREEN, `${report.summary.pass} pass`)} · ` +
      `${paint(YELLOW, `${report.summary.warn} warn`)} · ` +
      `${paint(RED, `${report.summary.fail} fail`)} · ` +
      `${paint(CYAN, `${report.summary.info} info`)}`,
  );
  lines.push('');

  lines.push(paint(BOLD, 'Per-Page Scores'));
  for (const page of report.pages) {
    const scoreStr = paint(
      BOLD + scoreColor(page.score),
      `${String(page.score).padStart(3, ' ')}/100 (${page.grade})`,
    );
    const counts = paint(
      DIM,
      `[${page.summary.fail} fail, ${page.summary.warn} warn, ${page.ttfbMs}ms]`,
    );
    lines.push(`  ${scoreStr} ${page.finalUrl} ${counts}`);
  }
  lines.push('');

  const pageIssues = report.pages.flatMap((page) =>
    page.categories.flatMap((cat) =>
      cat.checks
        .filter((c) => c.status === 'fail' || c.status === 'warn')
        .map((c) => ({ pageUrl: page.finalUrl, catLabel: cat.label, check: c })),
    ),
  );

  if (pageIssues.length > 0) {
    lines.push(paint(BOLD, 'Actionable Findings'));
    for (const { pageUrl, catLabel, check } of pageIssues) {
      lines.push(
        `  [${statusBadge(check.status, paint)}] ${paint(BOLD, check.title)} ${paint(DIM, `(${catLabel} · ${pageUrl})`)}`,
      );
      lines.push(`         ${check.message}`);
      if (check.recommendation) {
        lines.push(`         ${paint(BLUE, 'Fix:')} ${check.recommendation}`);
      }
    }
    lines.push('');
  } else {
    lines.push(paint(GREEN + BOLD, '  No warnings or failures found across audited pages!'));
    lines.push('');
  }

  return lines.join('\n');
}
