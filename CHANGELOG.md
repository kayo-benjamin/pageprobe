# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Broken ARIA ID References (`broken-aria-references`)**: Fails when an `aria-labelledby` or `aria-describedby` attribute lists an ID (of possibly several, space-separated) that no element in the document has, so screen readers would announce no label or description. Passes when every reference resolves, and reports `info` when the page has neither attribute.

## [0.4.0] - 2026-12-15

### Added
- **RFC 9309 `robots.txt` Parser & AI Crawler Policy (`src/robots.ts`, `ai-crawlers-robots`)**: Parses `User-agent` groups with exact-agent precedence, longest-match `Allow`/`Disallow`, `*` wildcards, and `$` anchors, and reports what `robots.txt` decides for `GPTBot`, `ClaudeBot`, `PerplexityBot`, and `Google-Extended` (explicitly noting that `Google-Extended` is a `robots.txt` control token only and never appears in server access logs).
- **Sitemap Indexability Cross-Check (`sitemap-consistency`)**: For URLs listed in `sitemap.xml` (both in `--sitemap` mode and when the audited page appears in `/sitemap.xml`), flags contradictory search-engine signals: non-200 status or redirects, `Disallow` blocks in `robots.txt`, `noindex` via `<meta>` or `X-Robots-Tag`, and non-self-referencing canonicals.
- **`X-Robots-Tag` Inspection on PDFs & Images (`asset-x-robots-tag`)**: Sends `HEAD` requests to linked `.pdf` files, `og:image`, and `<img>` assets to detect accidental `noindex` / `noimageindex` / `none` `X-Robots-Tag` headers.
- **Explicit Automated vs. Manual Accessibility Scope (`a11y-manual-scope`)**: Clearly distinguishes server-HTML static checks from checks requiring manual verification (keyboard focus order, focus traps, rendered color contrast, screen-reader navigation, and dynamic ARIA states) across Terminal, Markdown, HTML, and JSON reports.

## [0.3.0] - 2026-12-12

### Added
- **Editor JSON Schema** (`schemas/pageprobe.config.schema.json`) for `pageprobe.config.json` autocomplete and validation — contributed by [@AyushPaul26](https://github.com/AyushPaul26) in [#6](https://github.com/kayo-benjamin/pageprobe/pull/6).
- **Same-Origin Custom HTTP Headers** (`-H` / `--header`, `headers` in `pageprobe.config.json` and `action.yml`) for auditing protected staging/preview environments without leaking credentials to third-party domains.
- **Multi-URL Batch Auditing** (`auditUrls()` SDK API, multiple positional CLI URLs, and `--urls-file <path>`).
- **Client-Side Rendering (SPA Shell) Advisory** (`csr-shell` info check in SEO) to clearly notify users when minimal initial HTML + JS bundles are detected.
- **Dependabot configuration** (`.github/dependabot.yml`) for automated weekly npm and GitHub Actions updates.

### Changed
- Upgraded GitHub Actions workflows (`ci.yml` and `release.yml`) to `actions/checkout@v7` and `actions/setup-node@v7`.

## [0.2.0] - 2026-12-12

### Added
- **Multi-page Sitemap Auditing** (`--sitemap`, `--max-pages`, and `auditSitemap()` SDK API) supporting `<urlset>` and `<sitemapindex>` discovery via `robots.txt` or `/sitemap.xml`.
- **Configuration File Support** (`pageprobe.config.json` auto-discovery and `--config <path>`), including `ignoreChecks` filtering before category scoring.
- **Reusable GitHub Action** (`action.yml` + `scripts/run-action.mjs`) with `score`, `grade`, `fail-count`, and `warn-count` outputs and automatic GitHub Job Summary Markdown reporting.
- **New Security Checks**:
  - `unsafe-target-blank`: detects external `target="_blank"` links missing `rel="noopener"` or `rel="noreferrer"`.
  - `security-txt`: validates RFC 9116 `/.well-known/security.txt` presence.
- **Sitemap Reporters**: `formatSitemapTerminalReport`, `formatSitemapJsonReport`, `formatSitemapMarkdownReport`, and `formatSitemapHtmlReport`.
- Terminal SVG demo preview in `README.md`.

## [0.1.0] - 2026-12-12

### Added
- Zero-dependency HTML parser (`parseHtml`, `decodeHtmlEntities`) and HTTP fetcher with redirect chain tracking.
- Six audit suites:
  - **Security**: HTTPS, HSTS, CSP, `X-Content-Type-Options`, frame protection, `Referrer-Policy`, `Permissions-Policy`, server tech leak, mixed content.
  - **SEO**: `<title>`, meta description, canonical link, `<h1>`, `robots.txt`, `sitemap.xml`, JSON-LD structured data.
  - **Social**: Open Graph (`og:title`, `og:description`, `og:url`, `og:type`, `og:image` live check) and Twitter Card tags.
  - **Accessibility**: `html[lang]`, viewport zoom restrictions, `img[alt]`, accessible names for links/buttons, form labels, heading hierarchy, `<main>` landmark.
  - **Links & Assets**: favicon detection, web app manifest validation, concurrent broken link checker.
  - **Performance**: TTFB, HTTP compression (`br`/`gzip`/`zstd`), `Cache-Control`/`ETag`, HTML payload size, render-blocking scripts, image dimensions.
- Four report formats: ANSI terminal dashboard, JSON, GitHub-flavored Markdown, and self-contained interactive HTML.
- CLI (`pageprobe`) with CI gating (`--min-score`, `--fail-on`), category filters (`--only`, `--skip`), and file output (`-o`).
- Programmatic TypeScript SDK (`auditUrl`) with full `.d.ts` type definitions.
