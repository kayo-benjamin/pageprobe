import type { CheckResult } from '../types.js';
import type { AuditContext } from './context.js';

const NON_LABELED_INPUT_TYPES = new Set(['hidden', 'submit', 'reset', 'button', 'image']);

/**
 * Runs static HTML accessibility checks aligned with common WCAG pitfalls.
 */
export async function runAccessibilityChecks(ctx: AuditContext): Promise<CheckResult[]> {
  const { parsed } = ctx;
  const checks: CheckResult[] = [];

  // 1. <html lang="...">
  if (parsed.htmlLang && parsed.htmlLang.length > 0) {
    checks.push({
      id: 'html-lang',
      category: 'accessibility',
      title: 'Document Language (html[lang])',
      status: 'pass',
      weight: 15,
      message: `<html lang="${parsed.htmlLang}"> is defined.`,
    });
  } else {
    checks.push({
      id: 'html-lang',
      category: 'accessibility',
      title: 'Document Language (html[lang])',
      status: 'fail',
      weight: 15,
      message: 'Missing lang attribute on <html> element.',
      recommendation: 'Set <html lang="en"> (or your page language) so screen readers pronounce text accurately.',
    });
  }

  // 2. Viewport zoom restrictions
  const vp = (parsed.viewportContent ?? '').toLowerCase();
  const disablesZoom =
    /user-scalable\s*=\s*(no|0)/i.test(vp) ||
    (() => {
      const match = /maximum-scale\s*=\s*([0-9.]+)/i.exec(vp);
      return match ? Number.parseFloat(match[1]!) <= 1 : false;
    })();

  if (disablesZoom) {
    checks.push({
      id: 'viewport-zoom',
      category: 'accessibility',
      title: 'Pinch-to-Zoom Support',
      status: 'fail',
      weight: 15,
      message: 'Viewport meta disables or locks user zooming.',
      recommendation: 'Remove user-scalable=no and maximum-scale=1 from the viewport meta tag.',
    });
  } else if (!parsed.hasViewportMeta) {
    checks.push({
      id: 'viewport-zoom',
      category: 'accessibility',
      title: 'Pinch-to-Zoom Support',
      status: 'warn',
      weight: 15,
      message: 'No <meta name="viewport"> tag found.',
      recommendation: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
    });
  } else {
    checks.push({
      id: 'viewport-zoom',
      category: 'accessibility',
      title: 'Pinch-to-Zoom Support',
      status: 'pass',
      weight: 15,
      message: 'Viewport allows pinch-to-zoom.',
    });
  }

  // 3. Image alt attributes (alt="" is valid for decorative images; omitting alt is a failure)
  const missingAlt = parsed.images.filter((img) => !img.hasAltAttribute);
  if (parsed.images.length === 0) {
    checks.push({
      id: 'img-alt',
      category: 'accessibility',
      title: 'Image Alt Attributes',
      status: 'info',
      weight: 0,
      message: 'No <img> elements found on the page.',
    });
  } else if (missingAlt.length > 0) {
    checks.push({
      id: 'img-alt',
      category: 'accessibility',
      title: 'Image Alt Attributes',
      status: 'fail',
      weight: 20,
      message: `${missingAlt.length} of ${parsed.images.length} <img> element(s) lack an alt attribute.`,
      recommendation: 'Add descriptive alt text to informative images, or alt="" to decorative images.',
      details: { missingSrcs: missingAlt.map((i) => i.src ?? '(no src)').slice(0, 10) },
    });
  } else {
    checks.push({
      id: 'img-alt',
      category: 'accessibility',
      title: 'Image Alt Attributes',
      status: 'pass',
      weight: 20,
      message: `All ${parsed.images.length} <img> element(s) have an alt attribute.`,
    });
  }

  // 4. Accessible names on links and buttons
  const unnamedLinks = parsed.anchors.filter(
    (a) =>
      a.href !== undefined &&
      !a.hasAriaHiddenOnly &&
      !a.text &&
      !a.ariaLabel?.trim() &&
      !a.ariaLabelledBy?.trim() &&
      !a.title?.trim() &&
      !a.hasImgWithAlt,
  );
  const unnamedButtons = parsed.buttons.filter(
    (b) =>
      !b.text &&
      !b.ariaLabel?.trim() &&
      !b.ariaLabelledBy?.trim() &&
      !b.title?.trim() &&
      !b.hasImgWithAlt,
  );
  const totalUnnamed = unnamedLinks.length + unnamedButtons.length;

  if (totalUnnamed > 0) {
    checks.push({
      id: 'interactive-accessible-names',
      category: 'accessibility',
      title: 'Link & Button Accessible Names',
      status: 'warn',
      weight: 15,
      message: `Found ${unnamedLinks.length} link(s) and ${unnamedButtons.length} button(s) without an accessible name.`,
      recommendation:
        'Provide visible text, aria-label, aria-labelledby, or child <img alt="..."> for icon-only links and buttons.',
    });
  } else {
    checks.push({
      id: 'interactive-accessible-names',
      category: 'accessibility',
      title: 'Link & Button Accessible Names',
      status: 'pass',
      weight: 15,
      message: 'All links and buttons have discernible accessible names.',
    });
  }

  // 5. Form control labels
  const labelableControls = parsed.formControls.filter(
    (c) => !(c.tag === 'input' && NON_LABELED_INPUT_TYPES.has(c.type ?? 'text')),
  );
  if (labelableControls.length === 0) {
    checks.push({
      id: 'form-labels',
      category: 'accessibility',
      title: 'Form Control Labels',
      status: 'info',
      weight: 0,
      message: 'No form inputs requiring labels were found.',
    });
  } else {
    const unlabeled = labelableControls.filter(
      (c) =>
        !c.insideLabel &&
        !(c.id && parsed.labelForIds.has(c.id)) &&
        !c.ariaLabel?.trim() &&
        !c.ariaLabelledBy?.trim() &&
        !c.title?.trim(),
    );

    if (unlabeled.length > 0) {
      checks.push({
        id: 'form-labels',
        category: 'accessibility',
        title: 'Form Control Labels',
        status: 'fail',
        weight: 15,
        message: `${unlabeled.length} of ${labelableControls.length} form control(s) lack an associated label.`,
        recommendation: 'Associate inputs with <label for="...">, wrap them in <label>, or add aria-label.',
      });
    } else {
      checks.push({
        id: 'form-labels',
        category: 'accessibility',
        title: 'Form Control Labels',
        status: 'pass',
        weight: 15,
        message: `All ${labelableControls.length} form control(s) have accessible labels.`,
      });
    }
  }

  // 6. Heading hierarchy (no skipped levels like H1 -> H4)
  if (parsed.headings.length === 0) {
    checks.push({
      id: 'heading-hierarchy',
      category: 'accessibility',
      title: 'Heading Hierarchy',
      status: 'warn',
      weight: 10,
      message: 'No heading elements (<h1>-<h6>) found.',
      recommendation: 'Use semantic headings in sequential order to structure document sections.',
    });
  } else {
    const skips: string[] = [];
    let prevLevel = parsed.headings[0]!.level;
    for (let i = 1; i < parsed.headings.length; i++) {
      const curr = parsed.headings[i]!.level;
      if (curr - prevLevel > 1) {
        skips.push(`H${prevLevel}->H${curr}`);
      }
      prevLevel = curr;
    }

    if (skips.length > 0) {
      checks.push({
        id: 'heading-hierarchy',
        category: 'accessibility',
        title: 'Heading Hierarchy',
        status: 'warn',
        weight: 10,
        message: `Heading levels skip order (${skips.slice(0, 5).join(', ')}).`,
        recommendation: 'Avoid jumping heading levels (e.g., H1 directly to H3); step sequentially.',
      });
    } else {
      checks.push({
        id: 'heading-hierarchy',
        category: 'accessibility',
        title: 'Heading Hierarchy',
        status: 'pass',
        weight: 10,
        message: 'Heading levels follow a sequential hierarchy.',
      });
    }
  }

  // 7. <main> landmark
  checks.push(
    parsed.hasMainLandmark
      ? {
          id: 'main-landmark',
          category: 'accessibility',
          title: 'Main Landmark (<main>)',
          status: 'pass',
          weight: 10,
          message: 'Page defines a <main> or role="main" landmark.',
        }
      : {
          id: 'main-landmark',
          category: 'accessibility',
          title: 'Main Landmark (<main>)',
          status: 'warn',
          weight: 10,
          message: 'No <main> or role="main" landmark found.',
          recommendation: 'Wrap primary page content in a <main> element for landmark navigation.',
        },
  );

  // 8. Duplicate IDs (breaks label[for], aria-labelledby, and aria-describedby)
  if (parsed.duplicateIds.length > 0) {
    const referencedDuplicates = parsed.duplicateIds.filter((id) => parsed.labelForIds.has(id));
    checks.push({
      id: 'duplicate-ids',
      category: 'accessibility',
      title: 'Unique Element IDs',
      status: 'fail',
      weight: 12,
      message: `Found ${parsed.duplicateIds.length} duplicate id attribute(s): ${parsed.duplicateIds.slice(0, 8).join(', ')}${referencedDuplicates.length > 0 ? ` (${referencedDuplicates.length} referenced by <label for>)` : ''}.`,
      recommendation:
        'Ensure every id attribute is unique across the document so <label for> and ARIA references resolve to the intended element.',
      details: { duplicateIds: parsed.duplicateIds.slice(0, 20), referencedDuplicates },
    });
  } else {
    checks.push({
      id: 'duplicate-ids',
      category: 'accessibility',
      title: 'Unique Element IDs',
      status: 'pass',
      weight: 12,
      message: 'All element id attributes are unique.',
    });
  }

  // 9. Positive tabindex values (disrupts natural keyboard focus order)
  if (parsed.positiveTabindexElements.length > 0) {
    const examples = parsed.positiveTabindexElements
      .slice(0, 5)
      .map((el) => `<${el.tag} tabindex="${el.tabindex}">`)
      .join(', ');
    checks.push({
      id: 'positive-tabindex',
      category: 'accessibility',
      title: 'No Positive tabindex Values',
      status: 'warn',
      weight: 10,
      message: `Found ${parsed.positiveTabindexElements.length} element(s) with positive tabindex (${examples}).`,
      recommendation:
        'Avoid tabindex > 0 as it disrupts natural keyboard tab order; use tabindex="0" or "-1" and rely on logical DOM order.',
      details: { elements: parsed.positiveTabindexElements.slice(0, 15) },
    });
  } else {
    checks.push({
      id: 'positive-tabindex',
      category: 'accessibility',
      title: 'No Positive tabindex Values',
      status: 'pass',
      weight: 10,
      message: 'No elements with positive tabindex (> 0) found.',
    });
  }

  // 10. aria-labelledby / aria-describedby must reference existing IDs
  const brokenReferences = parsed.ariaReferences
    .map((ref) => ({ ...ref, missingIds: ref.ids.filter((id) => !parsed.allIds.has(id)) }))
    .filter((ref) => ref.missingIds.length > 0);
  if (parsed.ariaReferences.length === 0) {
    checks.push({
      id: 'broken-aria-references',
      category: 'accessibility',
      title: 'ARIA ID References Resolve',
      status: 'info',
      weight: 0,
      message: 'No aria-labelledby or aria-describedby attributes found.',
    });
  } else if (brokenReferences.length > 0) {
    const missingIds = [...new Set(brokenReferences.flatMap((ref) => ref.missingIds))];
    const examples = brokenReferences
      .slice(0, 5)
      .map((ref) => `<${ref.tag} ${ref.attribute}="${ref.ids.join(' ')}">`)
      .join(', ');
    checks.push({
      id: 'broken-aria-references',
      category: 'accessibility',
      title: 'ARIA ID References Resolve',
      status: 'fail',
      weight: 10,
      message: `Found ${brokenReferences.length} aria-labelledby/aria-describedby attribute(s) referencing missing ID(s) ${missingIds.slice(0, 8).join(', ')} (${examples}).`,
      recommendation:
        'Make every ID listed in aria-labelledby and aria-describedby match an element id in the document; screen readers skip references that do not resolve, so the label or description is never announced.',
      details: {
        missingIds: missingIds.slice(0, 20),
        elements: brokenReferences.slice(0, 15).map(({ tag, attribute, ids, missingIds: missing }) => ({
          tag,
          attribute,
          ids,
          missingIds: missing,
        })),
      },
    });
  } else {
    checks.push({
      id: 'broken-aria-references',
      category: 'accessibility',
      title: 'ARIA ID References Resolve',
      status: 'pass',
      weight: 10,
      message: `All ${parsed.ariaReferences.length} aria-labelledby/aria-describedby attribute(s) reference existing IDs.`,
    });
  }

  // 11. Explicit scope disclosure: automated static HTML vs. manual accessibility testing
  checks.push({
    id: 'a11y-manual-scope',
    category: 'accessibility',
    title: 'Automated vs. Manual Testing Scope',
    status: 'info',
    weight: 0,
    message:
      'Automated checks inspect server-delivered HTML only (without executing JavaScript). Passing them does not guarantee full WCAG compliance — manual testing is still required for keyboard focus order, focus traps, rendered color contrast, screen-reader navigation, and dynamic ARIA states.',
    details: {
      analyzedLayer: 'server-html',
      automatedChecks: [
        'html[lang]',
        'viewport zoom lock',
        'img[alt] attributes',
        'link/button accessible names',
        'form control labels',
        'heading level skips',
        'main landmark',
        'unique element IDs',
        'no positive tabindex (> 0)',
        'aria-labelledby/aria-describedby references',
      ],
      requiresManualVerification: [
        'keyboard focus order & focus visibility',
        'modal/dialog focus traps',
        'rendered color contrast',
        'screen-reader navigation & live announcements',
        'dynamic JS/ARIA state updates',
      ],
    },
  });

  return checks;
}
