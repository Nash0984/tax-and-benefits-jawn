export function clerkContentSecurityPolicy(preview = false) {
  const clerk = 'https://*.clerk.accounts.dev https://*.clerk.com https://*.clerk.dev';
  const clerkConnect = `${clerk} https://*.client.protect.clerk.com:*`;
  return `default-src 'self'; script-src 'self' ${clerk} https://challenges.cloudflare.com; connect-src 'self' ${clerkConnect} https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; frame-src 'self' ${clerk} https://challenges.cloudflare.com; worker-src 'self' blob:; frame-ancestors ${preview ? "'self' https://replit.com https://*.replit.dev" : "'none'"}; base-uri 'self'; form-action 'self'`;
}
