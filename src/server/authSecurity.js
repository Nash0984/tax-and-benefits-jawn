export function authContentSecurityPolicy(preview = false) {
  const frameAncestors = preview
    ? "frame-ancestors 'self'"
    : "frame-ancestors 'none'";
  return [
    "default-src 'self'",
    "script-src 'self'",
    "connect-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestors,
  ].join('; ');
}
