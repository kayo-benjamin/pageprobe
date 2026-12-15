import { fetchResource } from '../fetcher.js';
import type { HtmlMetaTag } from '../html.js';
import type { CheckResult } from '../types.js';
import type { AuditContext } from './context.js';

const MAX_PREVIEW_BYTES = 5_000_000;
const MIN_PREVIEW_WIDTH = 600;
const MIN_PREVIEW_HEIGHT = 315;

function matchesMeta(tag: HtmlMetaTag, key: string): boolean {
  return tag.property === key || tag.name === key;
}

function getMetaContent(metas: readonly HtmlMetaTag[], key: string): string {
  const match = metas.find((tag) => matchesMeta(tag, key));
  return match?.content?.trim() ?? '';
}

function positiveInteger(value: string): number | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function resolveImageUrl(value: string, base: URL): string | undefined {
  try {
    return new URL(value, base).toString();
  } catch {
    return undefined;
  }
}

/**
 * Runs Open Graph and Twitter/X social card checks, including live og:image verification.
 */
export async function runSocialChecks(ctx: AuditContext): Promise<CheckResult[]> {
  const { url, options, parsed: { metas } } = ctx;
  const checks: CheckResult[] = [];

  // 1. og:title
  const ogTitle = getMetaContent(metas, 'og:title');
  checks.push(
    ogTitle
      ? {
          id: 'og-title',
          category: 'social',
          title: 'Open Graph Title (og:title)',
          status: 'pass',
          weight: 20,
          message: 'og:title is present.',
        }
      : {
          id: 'og-title',
          category: 'social',
          title: 'Open Graph Title (og:title)',
          status: 'warn',
          weight: 20,
          message: 'Missing <meta property="og:title">.',
          recommendation: 'Add og:title so link previews display an accurate headline.',
        },
  );

  // 2. og:description
  const ogDescription = getMetaContent(metas, 'og:description');
  checks.push(
    ogDescription
      ? {
          id: 'og-description',
          category: 'social',
          title: 'Open Graph Description (og:description)',
          status: 'pass',
          weight: 18,
          message: 'og:description is present.',
        }
      : {
          id: 'og-description',
          category: 'social',
          title: 'Open Graph Description (og:description)',
          status: 'warn',
          weight: 18,
          message: 'Missing <meta property="og:description">.',
          recommendation: 'Add og:description to improve social share cards.',
        },
  );

  // 3. og:url & og:type
  const ogUrl = getMetaContent(metas, 'og:url');
  const ogType = getMetaContent(metas, 'og:type');
  if (ogUrl && ogType) {
    checks.push({
      id: 'og-url-type',
      category: 'social',
      title: 'Open Graph URL & Type',
      status: 'pass',
      weight: 12,
      message: `og:url and og:type (${ogType}) are set.`,
    });
  } else {
    const missing = [!ogUrl && 'og:url', !ogType && 'og:type'].filter(Boolean).join(', ');
    checks.push({
      id: 'og-url-type',
      category: 'social',
      title: 'Open Graph URL & Type',
      status: 'warn',
      weight: 12,
      message: `Missing Open Graph metadata: ${missing}.`,
      recommendation: 'Include og:url and og:type (e.g., "website" or "article").',
    });
  }

  // 4. Twitter Card
  const twitterCard = getMetaContent(metas, 'twitter:card');
  checks.push(
    twitterCard
      ? {
          id: 'twitter-card',
          category: 'social',
          title: 'Twitter / X Card',
          status: 'pass',
          weight: 15,
          message: `twitter:card is set (${twitterCard}).`,
        }
      : {
          id: 'twitter-card',
          category: 'social',
          title: 'Twitter / X Card',
          status: 'warn',
          weight: 15,
          message: 'Missing <meta name="twitter:card">.',
          recommendation: 'Add <meta name="twitter:card" content="summary_large_image">.',
        },
  );

  // 5. og:image live verification
  const primary = metas.find((tag) => matchesMeta(tag, 'og:image'));
  const selectedImage = primary?.content?.trim()
    ? primary
    : metas.find((tag) => matchesMeta(tag, 'og:image:url'));
  const ogImage = selectedImage?.content?.trim();
  if (!selectedImage || !ogImage) {
    checks.push({
      id: 'og-image',
      category: 'social',
      title: 'Open Graph Image (og:image)',
      status: 'fail',
      weight: 30,
      message: 'Missing <meta property="og:image">.',
      recommendation: 'Add a 1200x630 og:image URL for rich previews on Slack, Discord, X, and LinkedIn.',
    });
  } else {
    const resolvedImageUrl = resolveImageUrl(ogImage, url);
    if (!resolvedImageUrl) {
      checks.push({
        id: 'og-image',
        category: 'social',
        title: 'Open Graph Image (og:image)',
        status: 'fail',
        weight: 30,
        message: `Invalid og:image URL: "${ogImage}".`,
        recommendation: 'Provide a valid absolute or root-relative image URL in og:image.',
      });
      return checks;
    }

    const res = await fetchResource(resolvedImageUrl, {
      ...options,
      needBody: false,
      allowedOrigin: url.origin,
    });
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const isImageType = !contentType || contentType.startsWith('image/');

    if (res.ok && isImageType) {
      const warnings: string[] = [];
      const bytes = positiveInteger(res.headers.get('content-length') ?? '');
      if (bytes !== undefined && bytes > MAX_PREVIEW_BYTES) {
        warnings.push(`Content-Length reports ${bytes} bytes, over the 5 MB preview recommendation.`);
      }

      // In document order, collect structured properties only from roots for this image.
      const imageProperties: HtmlMetaTag[] = [];
      let isSelectedImage = false;
      for (const tag of metas) {
        if (matchesMeta(tag, 'og:image') || matchesMeta(tag, 'og:image:url')) {
          const source = tag.content?.trim();
          isSelectedImage = Boolean(source && resolveImageUrl(source, url) === resolvedImageUrl);
        } else if (isSelectedImage) {
          imageProperties.push(tag);
        }
      }
      const width = positiveInteger(getMetaContent(imageProperties, 'og:image:width'));
      const height = positiveInteger(getMetaContent(imageProperties, 'og:image:height'));
      if (width !== undefined && width < MIN_PREVIEW_WIDTH) {
        warnings.push(`The declared width of ${width}px is below ${MIN_PREVIEW_WIDTH}px.`);
      }
      if (height !== undefined && height < MIN_PREVIEW_HEIGHT) {
        warnings.push(`The declared height of ${height}px is below ${MIN_PREVIEW_HEIGHT}px.`);
      }

      checks.push({
        id: 'og-image',
        category: 'social',
        title: 'Open Graph Image (og:image)',
        status: warnings.length ? 'warn' : 'pass',
        weight: 30,
        message: [
          `og:image is reachable (${res.status}${contentType ? `, ${contentType.split(';')[0]}` : ''}).`,
          ...warnings,
        ].join(' '),
        ...(warnings.length ? {
          recommendation: 'Use a preview image at or below 5 MB, ideally 1200 × 630px. Make the declared dimensions match the image.',
        } : {}),
        details: { url: resolvedImageUrl },
      });
    } else {
      checks.push({
        id: 'og-image',
        category: 'social',
        title: 'Open Graph Image (og:image)',
        status: 'fail',
        weight: 30,
        message: `og:image failed verification (status ${res.status || 'network error'}, content-type: ${contentType || 'unknown'}).`,
        recommendation: 'Ensure og:image returns HTTP 200 with a valid image/* Content-Type.',
        details: { url: resolvedImageUrl, status: res.status, contentType },
      });
    }
  }

  return checks;
}
