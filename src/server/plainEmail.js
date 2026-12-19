// Simple address check without a backtracking regular expression: no whitespace,
// exactly one "@", a local part, and a domain with a dot that has a character on
// each side. Equivalent to /^[^\s@]+@[^\s@]+\.[^\s@]+$/ (Sonar javascript:S8786).
export function isPlainEmail(value) {
  if (typeof value !== 'string') return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@')) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (/\s/.test(value[index])) return false;
  }
  // Some dot needs a character before it and a character after it.
  return value.slice(at + 1).slice(1, -1).includes('.');
}
