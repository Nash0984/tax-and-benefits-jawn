// Writes JSON with object keys sorted at every level and no spaces, so a partner and the state sign and check
// the same bytes. {"b":1,"a":[{"d":2,"c":3}]} becomes {"a":[{"c":3,"d":2}],"b":1}.
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
