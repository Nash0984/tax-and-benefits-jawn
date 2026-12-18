// Remove trailing "/" characters in one linear pass. The regular expression
// /\/+$/ takes quadratic time on a long run of slashes followed by another
// character (Sonar rule javascript:S8786).
export function trimTrailingSlashes(value) {
  const text = String(value || '');
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 47) end -= 1;
  return end === text.length ? text : text.slice(0, end);
}
