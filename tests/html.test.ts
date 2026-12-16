import { describe, expect, it } from 'vitest';
import { decodeHtmlEntities, parseHtml } from '../src/html.js';

describe('decodeHtmlEntities', () => {
  it('decodes named, decimal, and hex entities', () => {
    expect(decodeHtmlEntities('A &amp; B &lt;tag&gt; &#65; &#x1F680; &quot;hi&quot;')).toBe(
      'A & B <tag> A 🚀 "hi"',
    );
  });

  it('preserves unknown entities and invalid code points', () => {
    expect(decodeHtmlEntities('&unknown; &#999999999;')).toBe('&unknown; &#999999999;');
  });
});

describe('parseHtml', () => {
  it('ignores comments and raw script/style contents while capturing JSON-LD and script attrs', () => {
    const html = `<!doctype html>
    <html lang="en-US">
      <head>
        <!-- <title>Commented Title</title> -->
        <title>  Hello &amp; Welcome  </title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>body::before { content: "<img src='fake.png'>"; }</style>
        <script src="/app.js" defer></script>
        <script src="/blocking.js"></script>
        <script type="application/ld+json">{"@context":"https://schema.org"}</script>
        <script>const x = "<a href='/nope'>fake</a>";</script>
      </head>
      <body>
        <main>
          <h1>Main Heading</h1>
          <a href="/about" aria-label="About us"><span>About</span></a>
          <button type="button"><img src="/icon.svg" alt="Search"></button>
          <label for="email">Email</label>
          <input id="email" type="email" />
          <label>Name <input type="text" /></label>
          <img src="http://insecure.example/a.png" alt="" width="100" height="50">
        </main>
      </body>
    </html>`;

    const parsed = parseHtml(html);

    expect(parsed.htmlLang).toBe('en-US');
    expect(parsed.title).toBe('Hello & Welcome');
    expect(parsed.hasViewportMeta).toBe(true);
    expect(parsed.hasMainLandmark).toBe(true);
    expect(parsed.headings).toEqual([{ level: 1, text: 'Main Heading' }]);

    expect(parsed.scripts).toHaveLength(4);
    expect(parsed.scripts[0]).toMatchObject({ src: '/app.js', defer: true, inHead: true });
    expect(parsed.scripts[1]).toMatchObject({ src: '/blocking.js', defer: false, async: false, inHead: true });
    expect(parsed.scripts[2]?.type).toBe('application/ld+json');
    expect(parsed.scripts[2]?.textContent).toContain('schema.org');

    // Fake tags inside style/script must not be parsed
    expect(parsed.anchors).toHaveLength(1);
    expect(parsed.anchors[0]).toMatchObject({ href: '/about', text: 'About', ariaLabel: 'About us' });

    expect(parsed.buttons).toHaveLength(1);
    expect(parsed.buttons[0]?.hasImgWithAlt).toBe(true);

    expect(parsed.images).toHaveLength(2);
    expect(parsed.images[1]).toMatchObject({
      src: 'http://insecure.example/a.png',
      hasAltAttribute: true,
      alt: '',
      width: '100',
      height: '50',
    });

    expect(parsed.labelForIds.has('email')).toBe(true);
    expect(parsed.formControls[0]?.id).toBe('email');
    expect(parsed.formControls[1]?.insideLabel).toBe(true);
    expect(parsed.assetUrls).toContain('http://insecure.example/a.png');
  });

  it('handles unquoted attributes and boolean attributes', () => {
    const html = '<html lang=pt-BR><body><img src=/logo.png alt=Logo><script async src=/a.js></script></body></html>';
    const parsed = parseHtml(html);

    expect(parsed.htmlLang).toBe('pt-BR');
    expect(parsed.images[0]).toMatchObject({ src: '/logo.png', alt: 'Logo', hasAltAttribute: true });
    expect(parsed.scripts[0]).toMatchObject({ src: '/a.js', async: true });
  });
});

describe('inline SVG names', () => {
  it('records SVG names separately from control text and the document title', () => {
    const page = parseHtml(`
      <button><svg><title>Save</title></svg></button>
      <a href="/"><svg aria-label="Home" /></a>
      <button><svg aria-labelledby="search" /></button><span id="search">Search</span>
      <button><svg aria-hidden="true"><title>Decoration</title></svg>Next</button>
    `);
    expect(page.title).toBeUndefined();
    expect(page.buttons[0]).toMatchObject({ text: '', hasAccessibleSvg: true });
    expect(page.anchors[0]?.hasAccessibleSvg).toBe(true);
    expect(page.buttons[1]?.hasAccessibleSvg).toBe(true);
    expect(page.buttons[2]).toMatchObject({ text: 'Next', hasAccessibleSvg: false });
  });
});
