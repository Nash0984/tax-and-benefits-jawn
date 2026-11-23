const DEFAULT_PRODUCT_NAME = 'Benefits and Services';
const MAX_BRAND_TITLE_LENGTH = 100;

function normalizedLabel(value) {
  return value.toLowerCase()
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getHomeBrandTitle(branding, agencyName) {
  const configuredTitle = typeof branding?.brandTitle === 'string'
    ? branding.brandTitle.trim().slice(0, MAX_BRAND_TITLE_LENGTH) : '';
  if (configuredTitle) return configuredTitle;

  const safeAgencyName = typeof agencyName === 'string'
    ? agencyName.trim().slice(0, MAX_BRAND_TITLE_LENGTH) : '';
  if (!safeAgencyName) return DEFAULT_PRODUCT_NAME;
  if (normalizedLabel(safeAgencyName) === normalizedLabel(DEFAULT_PRODUCT_NAME)) return safeAgencyName;
  return `${safeAgencyName} · ${DEFAULT_PRODUCT_NAME}`;
}
