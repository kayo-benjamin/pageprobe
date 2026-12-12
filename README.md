# pageprobe

[![CI](https://github.com/kayo-benjamin/pageprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/kayo-benjamin/pageprobe/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)

**Zero-dependency pre-launch web auditor CLI, GitHub Action & TypeScript SDK.**

Inspect any URL — or an entire `sitemap.xml` — in seconds across **Security, SEO, Social Previews, Accessibility, Links & Assets, and Performance** with Terminal, JSON, GitHub-flavored Markdown, and self-contained interactive HTML reports.

No headless browser required. No bloated dependency tree. Just fast, deterministic checks built for local development and CI/CD quality gates.

![pageprobe terminal output](assets/terminal-demo.svg)

---

## Quick Start

Run directly with `npx` (no installation needed):

```bash
npx pageprobe https://example.com
```

Or audit multiple pages automatically from a site's `sitemap.xml`:

```bash
npx pageprobe https://example.com --sitemap --max-pages 10
```

Or install globally:

```bash
npm install -g pageprobe
pageprobe https://example.com
```

---

## What It Checks

| Category | Checks Included |
|---|---|
| **Security** | HTTPS enforcement, HSTS, Content-Security-Policy, `X-Content-Type-Options`, Clickjacking (`X-Frame-Options` / `frame-ancestors`), `Referrer-Policy`, `Permissions-Policy`, `X-Powered-By` exposure, mixed content (`http://` assets on HTTPS), external `target="_blank"` without `rel="noopener"`, RFC 9116 `/.well-known/security.txt` |
| **SEO** | `<title>` length, `<meta name="description">`, canonical link, single `<h1>`, `/robots.txt` crawlability, `/sitemap.xml` validation, JSON-LD (`application/ld+json`) syntax |
| **Social Previews** | `og:title`, `og:description`, `og:url`, `og:type`, `twitter:card`, and live HTTP + `image/*` verification of `og:image` |
| **Accessibility** | `<html lang>`, viewport pinch-to-zoom restrictions, `img[alt]`, accessible names on links/buttons, `<label>` associations on form controls, sequential heading hierarchy, `<main>` landmark |
| **Links & Assets** | Favicon resolution, Web App Manifest JSON validation, concurrent broken-link checker across page anchors |
| **Performance** | TTFB latency, Brotli/gzip/zstd compression, `Cache-Control` / `ETag`, HTML payload size, render-blocking `<head>` scripts, explicit `width`/`height` on images (CLS prevention) |

---

## CLI Usage

```bash
pageprobe <url> [options]
```

### Options

| Flag | Description | Default |
|---|---|---|
| `-f, --format <fmt>` | Output format: `terminal`, `json`, `markdown`, `html` | `terminal` |
| `-o, --output <path>` | Write report to a file instead of stdout | stdout |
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

### Examples

```bash
# Audit a local dev server (skipping outbound link checks)
pageprobe http://localhost:3000 --skip links

# Audit up to 15 pages from a site's sitemap and emit Markdown
pageprobe https://example.com --sitemap --max-pages 15 --format markdown -o audit.md

# Generate a self-contained interactive HTML report
pageprobe https://example.com --format html -o report.html

# Enforce a minimum score of 85 in CI/CD
pageprobe https://staging.example.com --min-score 85 --fail-on fail
```

---

## Configuration (`pageprobe.config.json`)

Create a `pageprobe.config.json` in your project root (or pass `--config <path>`) to share thresholds and check exclusions across your team. CLI flags always override config file values.

If pageprobe is installed locally, add the optional `$schema` reference below for editor autocomplete and validation. The path is relative to the config file; adjust it if the file is not next to `node_modules`. This adds editor checks without changing how pageprobe loads configs.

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
        uses: kayo-benjamin/pageprobe@v0.2.0
        with:
          url: ${{ github.event.deployment_status.target_url }}
          min-score: '80'
          fail-on: 'fail'
```

---

## Programmatic SDK (TypeScript / ESM)

Install as a library:

```bash
npm install pageprobe
```

```ts
import { auditSitemap, auditUrl, formatMarkdownReport } from 'pageprobe';

// Single-page audit
const report = await auditUrl('https://example.com', {
  maxLinks: 20,
  timeoutMs: 8000,
  ignoreChecks: ['security-txt'],
});

console.log(`Score: ${report.score}/100 (${report.grade})`);

if (report.summary.fail > 0) {
  console.error(formatMarkdownReport(report));
  process.exitCode = 1;
}

// Multi-page sitemap audit
const siteReport = await auditSitemap('https://example.com', { maxPages: 5 });
console.log(`Average score across ${siteReport.auditedPages} pages: ${siteReport.averageScore}/100`);
```

---

## Contributing

Contributions are welcome! Check out our open [`good first issue`](https://github.com/kayo-benjamin/pageprobe/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) tasks, read [CONTRIBUTING.md](CONTRIBUTING.md), and follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please report security issues responsibly following [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Kayo Vinícius
