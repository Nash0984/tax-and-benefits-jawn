// Writes JSON with object keys sorted at every level and no spaces, so a partner and the state sign and check
// the same bytes. {"b":1,"a":[{"d":2,"c":3}]} becomes {"a":[{"c":3,"d":2}],"b":1}.
const byKey = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(byKey);
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
