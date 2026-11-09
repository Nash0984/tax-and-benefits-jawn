// Browser copy of src/partners/canonicalJson.js. A test checks that both write the same bytes, because the
// state verifies the signature over exactly these bytes.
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
