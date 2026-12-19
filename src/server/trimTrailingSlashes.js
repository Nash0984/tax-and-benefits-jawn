// Remove trailing "/" characters in one linear pass. The regular expression
// /\/+$/ takes quadratic time on a long run of slashes followed by another
// character (Sonar rule javascript:S8786).
export function trimTrailingSlashes(value) {
  const text = String(value || '');
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 47) end -= 1;
  return end === text.length ? text : text.slice(0, end);
}

// Remove leading and trailing "/" characters, each in one linear pass.
export function trimSlashes(value) {
  const text = trimTrailingSlashes(value);
  let start = 0;
  while (start < text.length && text.charCodeAt(start) === 47) start += 1;
  return start === 0 ? text : text.slice(start);
}
