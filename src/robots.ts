export interface RobotsRule {
  type: 'allow' | 'disallow';
  path: string;
}

export interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
}

export interface ParsedRobotsTxt {
  groups: RobotsGroup[];
  sitemapUrls: string[];
  blocksAll: boolean;
}

export interface RobotsDecision {
  allowed: boolean;
  matchedAgent?: string;
  matchedRule?: string;
}

export interface AiCrawlerDecision extends RobotsDecision {
  agent: string;
  note?: string;
}

export const AI_CRAWLERS: ReadonlyArray<{ agent: string; note?: string }> = [
  { agent: 'GPTBot' },
  { agent: 'ClaudeBot' },
  { agent: 'PerplexityBot' },
  {
    agent: 'Google-Extended',
    note: 'robots.txt control token only (never appears in server access logs)',
  },
];

/**
 * Parses a robots.txt file into User-agent rule groups and Sitemap URLs (RFC 9309 semantics).
 */
export function parseRobotsTxt(content: string): ParsedRobotsTxt {
  const groups: RobotsGroup[] = [];
  const sitemapUrls: string[] = [];

  let currentGroup: RobotsGroup | null = null;
  let seenRuleInGroup = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) {
      currentGroup = null;
      seenRuleInGroup = false;
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const field = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (field === 'user-agent') {
      if (!value) continue;
      if (!currentGroup || seenRuleInGroup) {
        currentGroup = { agents: [], rules: [] };
        groups.push(currentGroup);
        seenRuleInGroup = false;
      }
      currentGroup.agents.push(value);
    } else if (field === 'allow' || field === 'disallow') {
      if (!currentGroup) continue;
      seenRuleInGroup = true;
      // An empty Disallow directive means "allow everything" per RFC 9309
      if (field === 'disallow' && value === '') {
        continue;
      }
      if (value) {
        currentGroup.rules.push({ type: field, path: value });
      }
    } else if (field === 'sitemap' && value) {
      sitemapUrls.push(value);
    }
  }

  const parsed: ParsedRobotsTxt = { groups, sitemapUrls, blocksAll: false };
  const starRoot = evaluateRobotsForAgent(parsed, '*', '/');
  parsed.blocksAll = !starRoot.allowed && starRoot.matchedRule === 'Disallow: /';
  return parsed;
}

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches a robots.txt rule pattern (supporting `*` wildcards and trailing `$` anchors)
 * against a URL path + optional query string.
 */
export function matchesRobotsPattern(pattern: string, pathWithQuery: string): boolean {
  if (!pattern) return false;

  const endAnchored = pattern.endsWith('$');
  const core = endAnchored ? pattern.slice(0, -1) : pattern;

  let regexStr = '^';
  for (const ch of core) {
    regexStr += ch === '*' ? '.*' : escapeRegexChar(ch);
  }
  if (endAnchored) {
    regexStr += '$';
  }

  return new RegExp(regexStr).test(pathWithQuery);
}

/**
 * Evaluates whether `userAgent` is allowed to crawl `pathWithQuery` according to `robots`.
 * Follows RFC 9309: exact User-agent groups override `*`, longest matching rule wins,
 * and `Allow` wins ties against `Disallow`.
 */
export function evaluateRobotsForAgent(
  robots: ParsedRobotsTxt,
  userAgent: string,
  pathWithQuery: string,
): RobotsDecision {
  const normalizedTarget = userAgent.toLowerCase();
  const normalizedPath = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;

  const exactGroups = robots.groups.filter((g) =>
    g.agents.some((a) => a.toLowerCase() === normalizedTarget),
  );
  const applicableGroups =
    exactGroups.length > 0
      ? exactGroups
      : robots.groups.filter((g) => g.agents.some((a) => a === '*'));

  if (applicableGroups.length === 0) {
    return { allowed: true };
  }

  const matchedAgent = exactGroups.length > 0 ? userAgent : '*';
  let bestRule: RobotsRule | null = null;
  let bestLen = -1;

  for (const group of applicableGroups) {
    for (const rule of group.rules) {
      if (!matchesRobotsPattern(rule.path, normalizedPath)) continue;
      const ruleLen = rule.path.length;
      if (
        ruleLen > bestLen ||
        (ruleLen === bestLen && rule.type === 'allow' && bestRule?.type === 'disallow')
      ) {
        bestRule = rule;
        bestLen = ruleLen;
      }
    }
  }

  if (!bestRule) {
    return { allowed: true, matchedAgent };
  }

  return {
    allowed: bestRule.type === 'allow',
    matchedAgent,
    matchedRule: `${bestRule.type === 'allow' ? 'Allow' : 'Disallow'}: ${bestRule.path}`,
  };
}

/**
 * Evaluates robots.txt policy for common AI crawlers and tokens on a given path.
 */
export function summarizeAiCrawlers(
  robots: ParsedRobotsTxt,
  pathWithQuery: string,
): AiCrawlerDecision[] {
  return AI_CRAWLERS.map(({ agent, note }) => {
    const decision = evaluateRobotsForAgent(robots, agent, pathWithQuery);
    return {
      agent,
      ...decision,
      ...(note ? { note } : {}),
    };
  });
}
