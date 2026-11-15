// Runs inside Chromium. Keep this serializable: no closure over Node state.
export function inspectDesign(expectedWidth) {
  const visible = (element) => Boolean(element.getClientRects().length)
    && getComputedStyle(element).visibility !== 'hidden';
  const text = (value) => value.trim().replace(/\s+/g, ' ');
  const banner = document.querySelector('.banner');
  const title = document.querySelector('.banner-title');
  const main = document.querySelector('main');
  const headings = [...document.querySelectorAll('h1')].filter(visible);
  const errors = [];
  const officialStyles = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
    .find((rule) => rule.href?.includes('/uswds-build/css/uswds.min.css'))?.styleSheet;
  if (!officialStyles || ![...officialStyles.cssRules].some((rule) => rule.cssText.includes('.usa-button'))) {
    errors.push('Official USWDS stylesheet is not loaded');
  }
  if ([...document.querySelectorAll('.button:not(.usa-button)')].some(visible)) {
    errors.push('A shared action is missing its official USWDS button component class');
  }
  if (!banner || !visible(banner)) errors.push('Missing visible shared banner');
  if (!title || !visible(title)) errors.push('Missing visible shared banner title');
  if (!main || !visible(main)) errors.push('Missing visible main landmark');
  if (headings.length !== 1) errors.push(`Expected one visible h1, found ${headings.length}`);
  if (document.documentElement.scrollWidth > (expectedWidth || innerWidth) + 1) errors.push('Page overflows the configured viewport');
  if (expectedWidth && innerWidth > expectedWidth + 1) errors.push('Mobile viewport auto-scaled to fit overflowing content');
  if (document.querySelector('.workspace-home[aria-busy="true"]')) errors.push('Workspace entry has not finished loading');
  if (main && [main, ...main.querySelectorAll('*')].filter(visible).some((element) =>
    !element.closest('pre,code') && [...element.childNodes].some((node) =>
      node.nodeType === Node.TEXT_NODE && /^(null|undefined)$/.test(node.textContent.trim())))) {
    errors.push('Visible raw null/undefined placeholder');
  }
  const inputs = [...document.querySelectorAll('input:not([type=hidden]),select,textarea')]
    .filter(visible);
  if (inputs.some((input) => !input.labels?.length && !input.getAttribute('aria-label')
    && !input.getAttribute('aria-labelledby'))) errors.push('Visible form control lacks a label');
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const font = root.getPropertyValue('--font').trim();
  if (font && body.fontFamily.replaceAll('"', '') !== font.replaceAll('"', '')) {
    errors.push('Body typography differs from shared font');
  }
  const reference = document.querySelector('#design-reference')?.contentDocument;
  if (!reference) errors.push('Missing shared-style comparison');
  if (reference && banner && title) {
    const pairs = [
      [banner, '.banner', ['backgroundColor', 'borderBottomWidth', 'borderBottomColor']],
      [title, '.banner-title', ['fontFamily', 'fontSize', 'fontWeight']],
      [document.querySelector('.banner-inner'), '.banner-inner', ['minHeight', 'paddingLeft', 'paddingRight', 'maxWidth']],
      [headings[0], 'h1', ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing']],
    ];
    for (const [element, selector, properties] of pairs) {
      if (!element) { errors.push(`Missing ${selector}`); continue; }
      const actual = getComputedStyle(element);
      const expected = reference.defaultView.getComputedStyle(reference.querySelector(selector));
      for (const property of properties) {
        if (actual[property] !== expected[property]) errors.push(`${selector} differs: ${property}`);
      }
    }
  }
  return {
    errors,
    heading: headings.map((element) => text(element.textContent)),
    banner: banner ? {
      background: getComputedStyle(banner).backgroundColor,
      border: getComputedStyle(banner).borderBottomColor,
      font: title ? getComputedStyle(title).fontFamily : null,
      size: title ? getComputedStyle(title).fontSize : null,
    } : null,
    controls: inputs.length,
  };
}
