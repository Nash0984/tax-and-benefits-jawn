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
  const usesSharedStyles = [...document.styleSheets].some((sheet) => sheet.href?.includes('/styles.css'));
  const officialStyles = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
    .find((rule) => rule.href?.includes('/uswds-build/css/uswds.min.css'))?.styleSheet;
  if (usesSharedStyles && (!officialStyles || ![...officialStyles.cssRules].some((rule) => rule.cssText.includes('.usa-button')))) {
    errors.push('Official USWDS stylesheet is not loaded');
  }
  if ([...document.querySelectorAll('.button:not(.usa-button)')].some(visible)) {
    errors.push('A shared action is missing its official USWDS button component class');
  }
  if (banner && (!visible(banner) || !title || !visible(title))) errors.push('Visible shared banner needs a visible title');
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
  // USWDS hint gray is 4.45:1 on the shared page color, under the 4.5:1 that WCAG 1.4.3 requires.
  if (usesSharedStyles && [...document.querySelectorAll('.usa-hint')].filter(visible)
    .some((element) => getComputedStyle(element).color === 'rgb(113, 118, 122)')) {
    errors.push('Hint text uses the low contrast USWDS gray');
  }
  // WCAG 2.5.3: a spoken name has to hold the words a person can see on the button.
  const unnamed = [...document.querySelectorAll('button[aria-label]')].filter(visible).find((button) => {
    const shown = text(button.innerText).toLowerCase();
    return /[a-z]/.test(shown) && !text(button.getAttribute('aria-label')).toLowerCase().includes(shown);
  });
  if (unnamed) errors.push(`Button named "${unnamed.getAttribute('aria-label')}" shows "${text(unnamed.innerText)}"`);
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const font = root.getPropertyValue('--font').trim();
  if (usesSharedStyles && font && body.fontFamily.replaceAll('"', '') !== font.replaceAll('"', '')) {
    errors.push('Body typography differs from shared font');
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
