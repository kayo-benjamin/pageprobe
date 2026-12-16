# pageprobe

[![CI](https://github.com/kayo-benjamin/pageprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/kayo-benjamin/pageprobe/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/pageprobe.svg)](https://www.npmjs.com/package/pageprobe)
[![npm downloads](https://img.shields.io/npm/dm/pageprobe.svg)](https://www.npmjs.com/package/pageprobe)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)

**Zero-dependency pre-launch web auditor CLI, GitHub Action & TypeScript SDK.**

Inspect any URL, list of URLs, or entire `sitemap.xml` in seconds across **Security, SEO, Social Previews, Accessibility, Links & Assets, and Performance** — with Terminal, JSON, GitHub-flavored Markdown, and self-contained interactive HTML reports.

No headless browser required. No bloated dependency tree. Just fast, deterministic checks built for local development, staging environments, and CI/CD quality gates.

![pageprobe terminal output](assets/terminal-demo.svg)

---

## Quick Start

Run directly with `npx` (no installation needed):

```bash
npx pageprobe https://example.com
```

Audit multiple pages at once — via `sitemap.xml`, positional arguments, or a file:

```bash
npx pageprobe https://example.com --sitemap --max-pages 10
npx pageprobe https://example.com https://example.com/pricing
npx pageprobe --urls-file urls.txt
```

Audit protected staging/preview URLs with same-origin custom headers (never leaked to external links):

```bash
npx pageprobe https://staging.example.com -H "Authorization: Bearer $TOKEN"
```

---

## What It Checks

| Category | Checks Included |
|---|---|
| **Security** | HTTPS enforcement, HSTS, Content-Security-Policy, `X-Content-Type-Options`, Clickjacking (`X-Frame-Options` / `frame-ancestors`), `Referrer-Policy`, `Permissions-Policy`, `X-Powered-By` exposure, mixed content (`http://` assets on HTTPS), external `target="_blank"` without `rel="noopener"`, RFC 9116 `/.well-known/security.txt` |
| **SEO** | `<title>` length, `<meta name="description">`, canonical link, single `<h1>`, `/robots.txt` crawlability, AI crawler policy (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`), `/sitemap.xml` validation & indexability cross-check (200 OK, not Disallowed, no `noindex`, self-canonical), `X-Robots-Tag` headers on PDFs & images, JSON-LD (`application/ld+json`) syntax, Client-Side Rendering (SPA shell) advisory |
| **Social Previews** | `og:title`, `og:description`, `og:url`, `og:type`, `twitter:card`, and live HTTP + `image/*` verification of `og:image` |
| **Accessibility** | `<html lang>`, viewport pinch-to-zoom restrictions, `img[alt]`, accessible names on links/buttons (`text`, `aria-label`, `aria-labelledby`, `title`, `<img alt>`), `<label>` associations on form controls, sequential heading hierarchy, `<main>` landmark, duplicate `id` detection, positive `tabindex` (`> 0`) detection, `aria-labelledby`/`aria-describedby` references to missing IDs, plus explicit automated (server HTML) vs. manual testing scope disclosure |
| **Links & Assets** | Favicon resolution, Web App Manifest JSON validation, concurrent broken-link checker across page anchors |
| **Performance** | TTFB latency, Brotli/gzip/zstd compression, `Cache-Control` / `ETag`, HTML payload size, render-blocking `<head>` scripts, explicit `width`/`height` on images (CLS prevention) |

---

## CLI Usage

```bash
pageprobe <url...> [options]
```

### Options

| Flag | Description | Default |
|---|---|---|
| `-f, --format <fmt>` | Output format: `terminal`, `json`, `markdown`, `html` | `terminal` |
| `-o, --output <path>` | Write report to a file instead of stdout | stdout |
| `-H, --header <Name: Val>` | Custom HTTP header for same-origin requests (repeatable) | — |
| `--urls-file <path>` | Audit newline-separated URLs from a text file (`#` comments ignored) | — |
| `--sitemap` | Discover and audit multiple pages from `sitemap.xml` | `false` |
| `--max-pages <n>` | Maximum sitemap pages to audit in `--sitemap` mode | `10` |
| `--config <path>` | Path to config JSON file (auto-loads `pageprobe.config.json`) | — |
| `--min-score <0-100>` | Exit with code `1` if score is below threshold | — |
| `--fail-on <level>` | Exit with code `1` on any `fail` or `warn` check (`fail` \| `warn`) | — |
| `--only <list>` | Comma-separated categories (`security,seo,social,accessibility,links,performance`) | all |
| `--skip <list>` | Comma-separated categories to skip | — |
| `--max-links <n>` | Maximum unique page links to check (`0` disables link checking) | `30` |
| `--timeout <ms>` | Per-request HTTP timeout in milliseconds | `10000` |
| `--concurrency <n>` | Maximum concurrent requests when verifying links | `6` |
| `--no-color` | Disable ANSI colors in terminal output | `false` |
| `-v, --version` | Print version | — |
| `-h, --help` | Print help | — |

---

## Configuration (`pageprobe.config.json`)

Create a `pageprobe.config.json` in your project root (or pass `--config <path>`) to share thresholds and check exclusions across your team. CLI flags always override config file values.

If `pageprobe` is installed locally, add the optional `$schema` reference below for editor autocomplete and validation (thanks to [@AyushPaul26](https://github.com/AyushPaul26)):

```json
{
  "$schema": "./node_modules/pageprobe/schemas/pageprobe.config.schema.json",
  "minScore": 85,
  "failOn": "fail",
  "skipCategories": ["links"],
  "ignoreChecks": ["permissions-policy", "security-txt"],
  "maxLinks": 20,
  "maxPages": 10
}
```

---

## GitHub Action (Reusable Composite Action)

Use **pageprobe** directly in any GitHub Actions workflow — it writes a full Markdown report to the Job Summary and exposes `score`, `grade`, `fail-count`, and `warn-count` outputs:

```yaml
name: Website Audit

on:
  deployment_status:

jobs:
  audit:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - name: Run pageprobe audit
        id: probe
        uses: kayo-benjamin/pageprobe@v0.4.0
        with:
          url: ${{ github.event.deployment_status.target_url }}
          min-score: '80'
          fail-on: 'fail'
          headers: |
            x-vercel-protection-bypass: ${{ secrets.VERCEL_BYPASS_SECRET }}
```

---

## Programmatic SDK (TypeScript / ESM)

```bash
npm install pageprobe
```

```ts
import { auditSitemap, auditUrl, auditUrls, formatMarkdownReport } from 'pageprobe';

// Single-page audit (with optional same-origin staging headers)
const report = await auditUrl('https://staging.example.com', {
  maxLinks: 20,
  timeoutMs: 8000,
  ignoreChecks: ['security-txt'],
  headers: { Authorization: `Bearer ${process.env.STAGING_TOKEN}` },
});

console.log(`Score: ${report.score}/100 (${report.grade})`);

// Multi-page explicit URL list or sitemap audit
const batch = await auditUrls(['https://example.com', 'https://example.com/pricing']);
const siteReport = await auditSitemap('https://example.com', { maxPages: 5 });

if (report.summary.fail > 0) {
  console.error(formatMarkdownReport(report));
  process.exitCode = 1;
}
```

---

## Contributing

Contributions are welcome! Browse open [`good first issue`](https://github.com/kayo-benjamin/pageprobe/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) tasks, join [GitHub Discussions](https://github.com/kayo-benjamin/pageprobe/discussions), read [CONTRIBUTING.md](CONTRIBUTING.md), and follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please report security issues responsibly following [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Kayo Vinícius
