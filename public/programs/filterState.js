const keys = ['q', 'family', 'jurisdiction', 'category'];

// Explicit empty jurisdiction means all jurisdictions. Absence on first entry
// uses the agency's jurisdiction; neither option changes record permissions.
export function readDirectoryFilters(search, defaultJurisdiction = '') {
  const params = new URLSearchParams(search);
  return Object.fromEntries(keys.map((key) => [key, params.has(key)
    ? (params.get(key) || '').slice(0, key === 'q' ? 200 : 160)
    : key === 'jurisdiction' ? defaultJurisdiction : '']));
}

export function directoryFilterUrl(href, state) {
  const url = new URL(href);
  for (const key of keys) {
    const value = String(state[key] || '').slice(0, key === 'q' ? 200 : 160);
    if (value || key === 'jurisdiction') url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
