// The agency's primary color is used for links and labels on every page shade the app has, not only on white.
// Values come from public/styles.css, and tests/agencyColorContrast.test.js fails when the two differ.

/** WCAG 2.2, success criterion 1.4.3: normal-size text needs at least 4.5:1. */
export const MINIMUM_TEXT_CONTRAST = 4.5;

export const PAGE_SHADES = Object.freeze([
  { name: 'white', color: '#FFFFFF' },
  { name: 'the panels', color: '#FBFCF8' },
  { name: 'the gray page', color: '#EDF2EE' },
  { name: 'the darkest part of the gray page', color: '#E3ECE6' },
  { name: 'the soft gray panels', color: '#F3F6F2' },
  { name: 'the warm panels', color: '#F7F4EB' },
  { name: 'the success messages', color: '#E6F1E9' },
  { name: 'the warning messages', color: '#F6F0E1' },
  { name: 'the error messages', color: '#F6EAE5' },
].map(Object.freeze));

const channels = (hex) => hex.slice(1).match(/../g).map((part) => Number.parseInt(part, 16));

function luminance(hex) {
  const [red, green, blue] = channels(hex)
    .map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

export function contrastRatio(first, second) {
  const [darker, lighter] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The pale version of the primary color that chips and selected choices use as a background. */
export function primaryTint(hex) {
  return `#${channels(hex)
    .map((value) => Math.round(value * 0.08 + 255 * 0.92).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** The app background where this color is hardest to read. */
export function lowestPageContrast(hex) {
  return [...PAGE_SHADES, { name: 'its own pale tint', color: primaryTint(hex) }]
    .map(({ name, color }) => ({ name, ratio: contrastRatio(hex, color) }))
    .sort((a, b) => a.ratio - b.ratio)[0];
}

/** Why a six-digit primary color cannot be used, or null when it reads well on every page shade. */
export function primaryColorProblem(hex) {
  const { name, ratio } = lowestPageContrast(hex);
  if (ratio >= MINIMUM_TEXT_CONTRAST) return null;
  // Rounded down, so a color that misses by a little is never shown as 4.5.
  const shown = (Math.floor(ratio * 10) / 10).toFixed(1);
  return `This color is too faint to read on ${name}. Its contrast there is ${shown}:1, and text needs at least ${MINIMUM_TEXT_CONTRAST}:1. Choose a darker color.`;
}
