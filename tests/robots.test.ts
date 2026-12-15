import { describe, expect, it } from 'vitest';
import {
  evaluateRobotsForAgent,
  matchesRobotsPattern,
  parseRobotsTxt,
  summarizeAiCrawlers,
} from '../src/robots.js';

describe('matchesRobotsPattern', () => {
  it('supports prefix matching, * wildcards, and $ end anchors', () => {
    expect(matchesRobotsPattern('/admin', '/admin/panel')).toBe(true);
    expect(matchesRobotsPattern('/admin', '/public')).toBe(false);
    expect(matchesRobotsPattern('/*.pdf$', '/docs/manual.pdf')).toBe(true);
    expect(matchesRobotsPattern('/*.pdf$', '/docs/manual.pdf?v=1')).toBe(false);
    expect(matchesRobotsPattern('/private/*/secret', '/private/a/b/secret/1')).toBe(true);
  });
});

describe('parseRobotsTxt & evaluateRobotsForAgent', () => {
  it('applies RFC 9309 exact-agent precedence and longest-match Allow over Disallow', () => {
    const robots = parseRobotsTxt(`
      User-agent: *
      Disallow: /private/
      Allow: /private/public-page
      Sitemap: https://example.com/sitemap.xml

      User-agent: GPTBot
      Disallow: /

      User-agent: ClaudeBot
      Allow: /docs/
      Disallow: /

      User-agent: Google-Extended
      Disallow: /
    `);

    expect(robots.blocksAll).toBe(false);
    expect(robots.sitemapUrls).toEqual(['https://example.com/sitemap.xml']);

    expect(evaluateRobotsForAgent(robots, '*', '/private/secret').allowed).toBe(false);
    expect(evaluateRobotsForAgent(robots, '*', '/private/public-page').allowed).toBe(true);
    expect(evaluateRobotsForAgent(robots, 'Googlebot', '/').allowed).toBe(true);

    const aiRoot = summarizeAiCrawlers(robots, '/');
    expect(aiRoot.find((c) => c.agent === 'GPTBot')?.allowed).toBe(false);
    expect(aiRoot.find((c) => c.agent === 'ClaudeBot')?.allowed).toBe(false);
    expect(aiRoot.find((c) => c.agent === 'PerplexityBot')?.allowed).toBe(true);
    expect(aiRoot.find((c) => c.agent === 'Google-Extended')?.allowed).toBe(false);
    expect(aiRoot.find((c) => c.agent === 'Google-Extended')?.note).toContain('never appears');

    const aiDocs = summarizeAiCrawlers(robots, '/docs/intro');
    expect(aiDocs.find((c) => c.agent === 'ClaudeBot')?.allowed).toBe(true);
  });

  it('treats empty Disallow as allowing all paths', () => {
    const robots = parseRobotsTxt('User-agent: *\nDisallow:\n');
    expect(robots.blocksAll).toBe(false);
    expect(evaluateRobotsForAgent(robots, '*', '/anything').allowed).toBe(true);
  });
});
