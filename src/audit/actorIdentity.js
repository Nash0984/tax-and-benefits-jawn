export function actorIdentifier(principal) {
  if (principal?.isPlatformOwner === true
    && typeof principal.id === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(principal.id)) {
    return `platform-owner:${principal.id}`;
  }
  if (Number.isSafeInteger(principal?.id) && principal.id > 0) return `staff:${principal.id}`;
  throw new TypeError('A verified staff or platform-owner principal is required for audit attribution.');
}
