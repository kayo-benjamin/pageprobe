import type { AuditReport, CheckResult, SitemapAuditReport } from '../types.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function scoreStrokeColor(score: number): string {
  if (score >= 90) return '#22c55e';
  if (score >= 75) return '#eab308';
  return '#ef4444';
}

function renderChecksHtml(checks: CheckResult[]): string {
  return checks
    .map((c) => {
      const safeStatus = escapeHtml(c.status);
      const safeTitle = escapeHtml(c.title);
      const safeMsg = escapeHtml(c.message);
      const safeRec = c.recommendation ? escapeHtml(c.recommendation) : '';

      return `<li class="check" data-status="${safeStatus}">
        <span class="badge badge-${safeStatus}">${safeStatus.toUpperCase()}</span>
        <div class="check-body">
          <div class="check-title">${safeTitle}</div>
          <div class="check-msg">${safeMsg}</div>
          ${safeRec ? `<div class="check-rec"><strong>Fix:</strong> ${safeRec}</div>` : ''}
        </div>
      </li>`;
    })
    .join('\n');
}

function renderHtmlDocument(opts: {
  pageTitle: string;
  eyebrow: string;
  heading: string;
  subMeta: string;
  score: number;
  grade: string;
  summary: { pass: number; warn: number; fail: number; info: number; total: number };
  bodyHtml: string;
}): string {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    circumference - (Math.max(0, Math.min(100, opts.score)) / 100) * circumference;
  const ringColor = scoreStrokeColor(opts.score);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(opts.pageTitle)}</title>
  <style>
    :root {
      --bg: #0b1020;
      --surface: #121a2f;
      --surface-2: #192440;
      --border: #253358;
      --text: #e6ecf8;
      --muted: #93a4c7;
      --pass: #22c55e;
      --warn: #eab308;
      --fail: #ef4444;
      --info: #38bdf8;
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f8fafc;
        --surface: #ffffff;
        --surface-2: #f1f5f9;
        --border: #e2e8f0;
        --text: #0f172a;
        --muted: #475569;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 2rem 1rem 4rem;
    }
    .container { max-width: 1020px; margin: 0 auto; }
    .hero {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1.5rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 1.5rem 2rem;
      margin-bottom: 1.5rem;
    }
    .hero h1 { margin: 0 0 0.25rem; font-size: 1.4rem; word-break: break-word; }
    .meta { color: var(--muted); font-size: 0.9rem; }
    .pills { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.75rem; }
    .pill {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 0.2rem 0.7rem;
      font-size: 0.82rem;
      font-weight: 600;
    }
    .ring-wrap { position: relative; width: 128px; height: 128px; flex-shrink: 0; }
    .ring-text {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-weight: 800;
    }
    .ring-score { font-size: 1.7rem; line-height: 1; }
    .ring-grade { font-size: 0.85rem; color: var(--muted); margin-top: 0.2rem; }
    .filters { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.25rem; }
    .filter-btn {
      cursor: pointer;
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.4rem 0.85rem;
      font-size: 0.85rem;
      font-weight: 600;
    }
    .filter-btn.active { border-color: var(--info); color: var(--info); }
    .grid { display: grid; grid-template-columns: 1fr; gap: 1rem; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 1.25rem 1.5rem;
    }
    .card-header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; margin-bottom: 0.6rem; }
    .card-header h2 { margin: 0; font-size: 1.1rem; word-break: break-word; }
    .cat-score { font-weight: 700; font-size: 1rem; flex-shrink: 0; }
    .cat-score span { color: var(--muted); font-weight: 500; }
    .bar-track { height: 6px; border-radius: 999px; background: var(--surface-2); overflow: hidden; margin-bottom: 1rem; }
    .bar-fill { height: 100%; border-radius: 999px; }
    .check-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.75rem; }
    .check { display: flex; align-items: flex-start; gap: 0.75rem; padding-top: 0.6rem; border-top: 1px solid var(--border); }
    .check:first-child { border-top: none; padding-top: 0; }
    .check.hidden { display: none; }
    .badge {
      font-size: 0.7rem;
      font-weight: 800;
      padding: 0.2rem 0.45rem;
      border-radius: 6px;
      min-width: 46px;
      text-align: center;
      margin-top: 0.15rem;
    }
    .badge-pass { background: rgba(34, 197, 94, 0.16); color: var(--pass); }
    .badge-warn { background: rgba(234, 179, 8, 0.16); color: var(--warn); }
    .badge-fail { background: rgba(239, 68, 68, 0.16); color: var(--fail); }
    .badge-info { background: rgba(56, 189, 248, 0.16); color: var(--info); }
    .check-title { font-weight: 600; font-size: 0.95rem; }
    .check-msg { color: var(--muted); font-size: 0.88rem; }
    .check-rec { font-size: 0.85rem; margin-top: 0.2rem; color: var(--info); }
    @media print {
      body { padding: 0; }
      .filters { display: none; }
      .card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="container">
    <section class="hero">
      <div>
        <div class="meta">${escapeHtml(opts.eyebrow)}</div>
        <h1>${escapeHtml(opts.heading)}</h1>
        <div class="meta">${escapeHtml(opts.subMeta)}</div>
        <div class="pills">
          <span class="pill" style="color:var(--pass)">${opts.summary.pass} Pass</span>
          <span class="pill" style="color:var(--warn)">${opts.summary.warn} Warn</span>
          <span class="pill" style="color:var(--fail)">${opts.summary.fail} Fail</span>
          <span class="pill" style="color:var(--info)">${opts.summary.info} Info</span>
        </div>
      </div>
      <div class="ring-wrap">
        <svg width="128" height="128" viewBox="0 0 128 128">
          <circle cx="64" cy="64" r="${radius}" fill="none" stroke="var(--surface-2)" stroke-width="10" />
          <circle cx="64" cy="64" r="${radius}" fill="none" stroke="${ringColor}" stroke-width="10"
            stroke-linecap="round" stroke-dasharray="${circumference.toFixed(2)}"
            stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 64 64)" />
        </svg>
        <div class="ring-text">
          <div class="ring-score">${opts.score}</div>
          <div class="ring-grade">Grade ${escapeHtml(opts.grade)}</div>
        </div>
      </div>
    </section>

    <div class="filters" role="group" aria-label="Filter checks by status">
      <button class="filter-btn active" data-filter="all">All (${opts.summary.total})</button>
      <button class="filter-btn" data-filter="fail">Fail (${opts.summary.fail})</button>
      <button class="filter-btn" data-filter="warn">Warn (${opts.summary.warn})</button>
      <button class="filter-btn" data-filter="pass">Pass (${opts.summary.pass})</button>
      <button class="filter-btn" data-filter="info">Info (${opts.summary.info})</button>
    </div>

    <main class="grid">
      ${opts.bodyHtml}
    </main>
  </div>
  <script>
    (function () {
      var buttons = document.querySelectorAll('.filter-btn');
      var checks = document.querySelectorAll('.check');
      buttons.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var filter = btn.getAttribute('data-filter');
          buttons.forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          checks.forEach(function (item) {
            var status = item.getAttribute('data-status');
            if (filter === 'all' || status === filter) {
              item.classList.remove('hidden');
            } else {
              item.classList.add('hidden');
            }
          });
        });
      });
    })();
  </script>
</body>
</html>`;
}

/**
 * Formats an AuditReport as a self-contained, XSS-safe interactive HTML document.
 */
export function formatHtmlReport(report: AuditReport): string {
  const categoryCards = report.categories
    .map((cat) => {
      const catColor = scoreStrokeColor(cat.score);
      return `<section class="card">
        <header class="card-header">
          <h2>${escapeHtml(cat.label)}</h2>
          <div class="cat-score" style="color:${catColor}">${cat.score}/100 <span>(${escapeHtml(cat.grade)})</span></div>
        </header>
        <div class="bar-track"><div class="bar-fill" style="width:${cat.score}%;background:${catColor}"></div></div>
        <ul class="check-list">${renderChecksHtml(cat.checks)}</ul>
      </section>`;
    })
    .join('\n');

  const a11yScopeNotice = report.categories.some((c) => c.category === 'accessibility')
    ? `<section class="card" aria-label="Accessibility audit scope">
        <header class="card-header">
          <h2>Accessibility Audit Scope</h2>
          <div class="cat-score" style="color:var(--info)">Static HTML + Manual Checklist</div>
        </header>
        <div class="check-msg"><strong>Verified automatically (server-delivered HTML only, no JS execution):</strong> html[lang], viewport zoom restrictions, img[alt], link/button accessible names, form labels, heading hierarchy, and &lt;main&gt; landmark.</div>
        <div class="check-rec" style="margin-top:0.5rem"><strong>Requires manual testing:</strong> keyboard focus order (Tab), focus traps, rendered color contrast, screen-reader navigation, and dynamic ARIA states. Passing automated checks does not guarantee full WCAG compliance.</div>
      </section>`
    : '';

  return renderHtmlDocument({
    pageTitle: `pageprobe Report — ${report.finalUrl}`,
    eyebrow: `pageprobe v${report.version} · ${report.auditedAt}`,
    heading: report.finalUrl,
    subMeta: `HTTP ${report.httpStatus} · TTFB ${report.ttfbMs}ms · ${(report.htmlBytes / 1024).toFixed(1)} KB · Duration ${report.durationMs}ms`,
    score: report.score,
    grade: report.grade,
    summary: report.summary,
    bodyHtml: `${categoryCards}\n${a11yScopeNotice}`,
  });
}

/**
 * Formats a SitemapAuditReport as a self-contained, XSS-safe interactive HTML document.
 */
export function formatSitemapHtmlReport(report: SitemapAuditReport): string {
  const pageCards = report.pages
    .map((page) => {
      const pageColor = scoreStrokeColor(page.score);
      const nonPassChecks = page.categories.flatMap((cat) =>
        cat.checks.map((c) => ({
          ...c,
          title: `${cat.label}: ${c.title}`,
        })),
      );
      return `<section class="card">
        <header class="card-header">
          <h2>${escapeHtml(page.finalUrl)}</h2>
          <div class="cat-score" style="color:${pageColor}">${page.score}/100 <span>(${escapeHtml(page.grade)})</span></div>
        </header>
        <div class="bar-track"><div class="bar-fill" style="width:${page.score}%;background:${pageColor}"></div></div>
        <ul class="check-list">${renderChecksHtml(nonPassChecks)}</ul>
      </section>`;
    })
    .join('\n');

  return renderHtmlDocument({
    pageTitle: `pageprobe Sitemap Report — ${report.sitemapUrl}`,
    eyebrow: `pageprobe v${report.version} (sitemap) · ${report.auditedAt}`,
    heading: report.sitemapUrl,
    subMeta: `Audited ${report.auditedPages} of ${report.totalUrlsFound} URL(s) · Duration ${report.durationMs}ms`,
    score: report.averageScore,
    grade: report.grade,
    summary: report.summary,
    bodyHtml: pageCards,
  });
}
