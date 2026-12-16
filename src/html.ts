export interface HtmlMetaTag {
  name?: string;
  property?: string;
  httpEquiv?: string;
  content?: string;
  charset?: string;
}

export interface HtmlLinkTag {
  rel: string;
  href?: string;
  type?: string;
  sizes?: string;
}

export interface HtmlAnchor {
  href?: string;
  target?: string;
  rel?: string;
  text: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  title?: string;
  hasImgWithAlt: boolean;
  hasAccessibleSvg: boolean;
  hasAriaHiddenOnly: boolean;
}

export interface HtmlButton {
  text: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  title?: string;
  type?: string;
  hasImgWithAlt: boolean;
  hasAccessibleSvg: boolean;
}

export interface HtmlTabindexElement {
  tag: string;
  tabindex: number;
  id?: string;
}

export interface HtmlImage {
  src?: string;
  alt?: string;
  hasAltAttribute: boolean;
  width?: string;
  height?: string;
  loading?: string;
}

export interface HtmlHeading {
  level: number;
  text: string;
}

export interface HtmlScript {
  src?: string;
  type?: string;
  async: boolean;
  defer: boolean;
  inHead: boolean;
  textContent: string;
}

export interface HtmlFormControl {
  tag: string;
  type?: string;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  title?: string;
  placeholder?: string;
  insideLabel: boolean;
}

export interface ParsedHtml {
  htmlLang?: string;
  title?: string;
  metas: HtmlMetaTag[];
  links: HtmlLinkTag[];
  anchors: HtmlAnchor[];
  buttons: HtmlButton[];
  images: HtmlImage[];
  headings: HtmlHeading[];
  scripts: HtmlScript[];
  formControls: HtmlFormControl[];
  labelForIds: Set<string>;
  hasMainLandmark: boolean;
  assetUrls: string[];
  hasViewportMeta: boolean;
  viewportContent?: string;
  bodyTextLength: number;
  hasSpaMountRoot: boolean;
  allIds: Set<string>;
  duplicateIds: string[];
  positiveTabindexElements: HtmlTabindexElement[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
};

/**
 * Decodes common named and numeric HTML character entities.
 */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;

  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named ?? full;
  });
}

function normalizeWhitespace(input: string): string {
  return decodeHtmlEntities(input).replace(/\s+/g, ' ').trim();
}

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function parseAttributes(raw: string): { attrs: Record<string, string>; selfClosing: boolean } {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = raw.length;
  let selfClosing = false;

  while (i < len) {
    while (i < len && /\s/.test(raw[i]!)) i++;
    if (i >= len) break;

    if (raw[i] === '/') {
      if (i + 1 >= len || /\s/.test(raw[i + 1]!)) {
        selfClosing = true;
      }
      i++;
      continue;
    }

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(raw[i]!)) i++;
    const name = raw.slice(nameStart, i).toLowerCase();
    if (!name) {
      i++;
      continue;
    }

    while (i < len && /\s/.test(raw[i]!)) i++;

    if (raw[i] === '=') {
      i++;
      while (i < len && /\s/.test(raw[i]!)) i++;
      let value = '';
      const quote = raw[i];
      if (quote === '"' || quote === "'") {
        i++;
        const valStart = i;
        while (i < len && raw[i] !== quote) i++;
        value = raw.slice(valStart, i);
        if (raw[i] === quote) i++;
      } else {
        const valStart = i;
        while (i < len && !/[\s>]/.test(raw[i]!)) i++;
        value = raw.slice(valStart, i);
        if (value.endsWith('/') && i >= len) {
          selfClosing = true;
          value = value.slice(0, -1);
        }
      }
      attrs[name] = decodeHtmlEntities(value);
    } else {
      attrs[name] = '';
    }
  }

  return { attrs, selfClosing };
}

function findTagEnd(html: string, start: number): number {
  let i = start;
  let quote: '"' | "'" | null = null;
  while (i < html.length) {
    const ch = html[i]!;
    if (quote) {
      if (ch === quote) quote = null;
    } else {
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        return i;
      }
    }
    i++;
  }
  return -1;
}

/**
 * Parses an HTML document into structured elements needed by pageprobe audit checks.
 */
export function parseHtml(html: string): ParsedHtml {
  const result: ParsedHtml = {
    metas: [],
    links: [],
    anchors: [],
    buttons: [],
    images: [],
    headings: [],
    scripts: [],
    formControls: [],
    labelForIds: new Set<string>(),
    hasMainLandmark: false,
    assetUrls: [],
    hasViewportMeta: false,
    bodyTextLength: 0,
    hasSpaMountRoot: false,
    allIds: new Set<string>(),
    duplicateIds: [],
    positiveTabindexElements: [],
  };

  const idCounts = new Map<string, number>();

  let inHead = false;
  let inBody = false;
  let noscriptDepth = 0;
  let titleText = '';
  let inTitle = false;
  let labelDepth = 0;
  const SPA_ROOT_IDS = new Set(['root', 'app', '__next', '__nuxt', 'svelte']);

  let currentAnchor: {
    href?: string;
    target?: string;
    rel?: string;
    ariaLabel?: string;
    ariaLabelledBy?: string;
    title?: string;
    textParts: string[];
    hasImgWithAlt: boolean;
    hasAccessibleSvg: boolean;
  } | null = null;

  let currentButton: {
    ariaLabel?: string;
    ariaLabelledBy?: string;
    title?: string;
    type?: string;
    textParts: string[];
    hasImgWithAlt: boolean;
    hasAccessibleSvg: boolean;
  } | null = null;

  let currentHeading: { level: number; textParts: string[] } | null = null;

  // A nested SVG inherits aria-hidden from its enclosing SVG.
  const svgHidden: boolean[] = [];

  function markNamedSvg() {
    if (currentAnchor) currentAnchor.hasAccessibleSvg = true;
    if (currentButton) currentButton.hasAccessibleSvg = true;
  }

  function collectText(text: string) {
    if (inTitle) titleText += text;
    // SVG titles describe the icon, not the visible text of the control.
    if (svgHidden.at(-1) || (svgHidden.length && inTitle)) return;
    if (inBody && noscriptDepth === 0) {
      const cleaned = normalizeWhitespace(text);
      if (cleaned) result.bodyTextLength += cleaned.length;
    }
    if (currentAnchor) currentAnchor.textParts.push(text);
    if (currentButton) currentButton.textParts.push(text);
    if (currentHeading) currentHeading.textParts.push(text);
  }

  let i = 0;
  const len = html.length;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      collectText(html.slice(i));
      break;
    }
    if (lt > i) collectText(html.slice(i, lt));

    // HTML comment
    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    // Doctype / declarations / processing instructions
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const endDecl = html.indexOf('>', lt + 2);
      i = endDecl === -1 ? len : endDecl + 1;
      continue;
    }

    const gt = findTagEnd(html, lt + 1);
    if (gt === -1) break;

    const rawTag = html.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!rawTag) continue;

    // Closing tag
    if (rawTag.startsWith('/')) {
      const tagName = rawTag.slice(1).trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      if (tagName === 'svg') svgHidden.pop();
      if (tagName === 'head') inHead = false;
      if (tagName === 'body') inBody = false;
      if (tagName === 'noscript' && noscriptDepth > 0) noscriptDepth--;
      if (tagName === 'title' && inTitle) {
        inTitle = false;
        if (svgHidden.length) {
          if (!svgHidden.at(-1) && normalizeWhitespace(titleText)) markNamedSvg();
        } else if (result.title === undefined) {
          result.title = normalizeWhitespace(titleText);
        }
      }
      if (tagName === 'label' && labelDepth > 0) labelDepth--;
      if (tagName === 'a' && currentAnchor) {
        const text = normalizeWhitespace(currentAnchor.textParts.join(' '));
        result.anchors.push({
          href: currentAnchor.href,
          target: currentAnchor.target,
          rel: currentAnchor.rel,
          text,
          ariaLabel: currentAnchor.ariaLabel,
          ariaLabelledBy: currentAnchor.ariaLabelledBy,
          title: currentAnchor.title,
          hasImgWithAlt: currentAnchor.hasImgWithAlt,
          hasAccessibleSvg: currentAnchor.hasAccessibleSvg,
          hasAriaHiddenOnly: false,
        });
        currentAnchor = null;
      }
      if (tagName === 'button' && currentButton) {
        const text = normalizeWhitespace(currentButton.textParts.join(' '));
        result.buttons.push({
          text,
          ariaLabel: currentButton.ariaLabel,
          ariaLabelledBy: currentButton.ariaLabelledBy,
          title: currentButton.title,
          type: currentButton.type,
          hasImgWithAlt: currentButton.hasImgWithAlt,
          hasAccessibleSvg: currentButton.hasAccessibleSvg,
        });
        currentButton = null;
      }
      if (/^h[1-6]$/.test(tagName) && currentHeading) {
        const lvl = Number.parseInt(tagName.slice(1), 10);
        if (lvl === currentHeading.level) {
          result.headings.push({
            level: currentHeading.level,
            text: normalizeWhitespace(currentHeading.textParts.join(' ')),
          });
          currentHeading = null;
        }
      }
      continue;
    }

    // Opening tag
    const spaceIdx = rawTag.search(/[\s/]/);
    const tagName = (spaceIdx === -1 ? rawTag : rawTag.slice(0, spaceIdx)).toLowerCase();
    const attrSlice = spaceIdx === -1 ? '' : rawTag.slice(spaceIdx);
    const { attrs, selfClosing } = parseAttributes(attrSlice);
    const isVoid = selfClosing || VOID_ELEMENTS.has(tagName);

    // Handle raw text elements (<script>, <style>) so their contents aren't tokenized as HTML
    if (tagName === 'script' || tagName === 'style') {
      let bodyText = '';
      if (!selfClosing) {
        const closePattern = new RegExp(`</${tagName}\\b[^>]*>`, 'i');
        const rest = html.slice(i);
        const match = closePattern.exec(rest);
        if (match) {
          bodyText = rest.slice(0, match.index);
          i += match.index + match[0].length;
        } else {
          bodyText = rest;
          i = len;
        }
      }

      if (tagName === 'script') {
        if (attrs.src) result.assetUrls.push(attrs.src);
        result.scripts.push({
          src: attrs.src,
          type: attrs.type,
          async: Object.prototype.hasOwnProperty.call(attrs, 'async'),
          defer: Object.prototype.hasOwnProperty.call(attrs, 'defer'),
          inHead,
          textContent: bodyText,
        });
      }
      continue;
    }

    if (tagName === 'svg') {
      const hidden = svgHidden.at(-1) === true || attrs['aria-hidden']?.trim().toLowerCase() === 'true';
      if (!hidden && (attrs['aria-label']?.trim() || attrs['aria-labelledby']?.trim())) {
        markNamedSvg();
      }
      if (!isVoid) svgHidden.push(hidden);
    } else if (tagName === 'html' && attrs.lang !== undefined && result.htmlLang === undefined) {
      result.htmlLang = attrs.lang.trim();
    } else if (tagName === 'head') {
      inHead = !isVoid;
    } else if (tagName === 'body') {
      inHead = false;
      inBody = !isVoid;
    } else if (tagName === 'noscript') {
      if (!isVoid) noscriptDepth++;
    } else if (tagName === 'title' && !isVoid) {
      inTitle = true;
      titleText = '';
    } else if (tagName === 'meta') {
      const meta: HtmlMetaTag = {
        name: attrs.name?.toLowerCase(),
        property: attrs.property?.toLowerCase(),
        httpEquiv: attrs['http-equiv']?.toLowerCase(),
        content: attrs.content,
        charset: attrs.charset,
      };
      result.metas.push(meta);
      if (meta.name === 'viewport') {
        result.hasViewportMeta = true;
        result.viewportContent = attrs.content ?? '';
      }
    } else if (tagName === 'link') {
      const rel = (attrs.rel ?? '').toLowerCase();
      result.links.push({
        rel,
        href: attrs.href,
        type: attrs.type,
        sizes: attrs.sizes,
      });
      if (attrs.href) {
        result.assetUrls.push(attrs.href);
      }
    } else if (tagName === 'img') {
      const hasAltAttribute = Object.prototype.hasOwnProperty.call(attrs, 'alt');
      const alt = attrs.alt;
      if (attrs.src) result.assetUrls.push(attrs.src);
      result.images.push({
        src: attrs.src,
        alt,
        hasAltAttribute,
        width: attrs.width,
        height: attrs.height,
        loading: attrs.loading,
      });
      if (alt && alt.trim().length > 0) {
        if (currentAnchor) currentAnchor.hasImgWithAlt = true;
        if (currentButton) currentButton.hasImgWithAlt = true;
      }
    } else if (tagName === 'iframe' || tagName === 'video' || tagName === 'audio' || tagName === 'source') {
      if (attrs.src) result.assetUrls.push(attrs.src);
    } else if (tagName === 'a') {
      if (isVoid) {
        result.anchors.push({
          href: attrs.href,
          target: attrs.target,
          rel: attrs.rel,
          text: '',
          ariaLabel: attrs['aria-label'],
          ariaLabelledBy: attrs['aria-labelledby'],
          title: attrs.title,
          hasImgWithAlt: false,
          hasAccessibleSvg: false,
          hasAriaHiddenOnly: attrs['aria-hidden'] === 'true',
        });
      } else {
        currentAnchor = {
          href: attrs.href,
          target: attrs.target,
          rel: attrs.rel,
          ariaLabel: attrs['aria-label'],
          ariaLabelledBy: attrs['aria-labelledby'],
          title: attrs.title,
          textParts: [],
          hasImgWithAlt: false,
          hasAccessibleSvg: false,
        };
      }
    } else if (tagName === 'button') {
      if (isVoid) {
        result.buttons.push({
          text: '',
          ariaLabel: attrs['aria-label'],
          ariaLabelledBy: attrs['aria-labelledby'],
          title: attrs.title,
          type: attrs.type,
          hasImgWithAlt: false,
          hasAccessibleSvg: false,
        });
      } else {
        currentButton = {
          ariaLabel: attrs['aria-label'],
          ariaLabelledBy: attrs['aria-labelledby'],
          title: attrs.title,
          type: attrs.type,
          textParts: [],
          hasImgWithAlt: false,
          hasAccessibleSvg: false,
        };
      }
    } else if (/^h[1-6]$/.test(tagName)) {
      const level = Number.parseInt(tagName.slice(1), 10);
      if (isVoid) {
        result.headings.push({ level, text: '' });
      } else {
        currentHeading = { level, textParts: [] };
      }
    } else if (tagName === 'label') {
      if (attrs.for) result.labelForIds.add(attrs.for);
      if (!isVoid) labelDepth++;
    } else if (tagName === 'input' || tagName === 'select' || tagName === 'textarea') {
      result.formControls.push({
        tag: tagName,
        type: attrs.type?.toLowerCase(),
        id: attrs.id,
        ariaLabel: attrs['aria-label'],
        ariaLabelledBy: attrs['aria-labelledby'],
        title: attrs.title,
        placeholder: attrs.placeholder,
        insideLabel: labelDepth > 0,
      });
    } else if (tagName === 'main' || attrs.role?.toLowerCase() === 'main') {
      result.hasMainLandmark = true;
    }
    if (attrs.id) {
      const trimmedId = attrs.id.trim();
      if (trimmedId) {
        result.allIds.add(trimmedId);
        idCounts.set(trimmedId, (idCounts.get(trimmedId) ?? 0) + 1);
        if (SPA_ROOT_IDS.has(trimmedId.toLowerCase())) {
          result.hasSpaMountRoot = true;
        }
      }
    }

    if (attrs.tabindex !== undefined) {
      const rawTab = attrs.tabindex.trim();
      if (/^[+-]?\d+$/.test(rawTab)) {
        const tabVal = Number.parseInt(rawTab, 10);
        if (tabVal > 0) {
          result.positiveTabindexElements.push({
            tag: tagName,
            tabindex: tabVal,
            ...(attrs.id?.trim() ? { id: attrs.id.trim() } : {}),
          });
        }
      }
    }
  }

  for (const [id, count] of idCounts.entries()) {
    if (count > 1) {
      result.duplicateIds.push(id);
    }
  }

  return result;
}
