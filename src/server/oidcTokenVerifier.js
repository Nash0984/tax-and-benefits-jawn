import { createHmac, createPublicKey, timingSafeEqual, verify as cryptoVerify } from 'node:crypto';
import { trimTrailingSlashes } from './trimTrailingSlashes.js';

const ALG_MAP = Object.freeze({
  RS256: { digest: 'RSA-SHA256' },
  RS384: { digest: 'RSA-SHA384' },
  RS512: { digest: 'RSA-SHA512' },
  PS256: { digest: 'RSA-SHA256', padding: 6, saltLength: 32 },
  ES256: { digest: 'SHA256', dsaEncoding: 'ieee-p1363' },
  ES384: { digest: 'SHA384', dsaEncoding: 'ieee-p1363' },
  ES512: { digest: 'SHA512', dsaEncoding: 'ieee-p1363' },
});

function fromBase64Url(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64');
}

function toBase64Url(buffer) {
  return Buffer.from(buffer).toString('base64url');
}

export function sealCookieValue(payload, secret) {
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function unsealCookieValue(raw, secret, nowMs = Date.now()) {
  if (typeof raw !== 'string') return null;
  const dot = raw.indexOf('.');
  if (dot <= 0 || dot !== raw.lastIndexOf('.')) return null;
  const encoded = raw.slice(0, dot);
  const providedSig = raw.slice(dot + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let parsed;
  try {
    parsed = JSON.parse(fromBase64Url(encoded).toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || typeof parsed.exp !== 'number' || parsed.exp * 1000 <= nowMs) {
    return null;
  }
  return parsed;
}

export function parseCookies(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function satisfiesMfaAal(claims, requiredAal) {
  if (!requiredAal) return true;
  const target = String(requiredAal).trim().toLowerCase();
  const acr = typeof claims.acr === 'string' ? claims.acr.toLowerCase() : '';
  const amr = Array.isArray(claims.amr) ? claims.amr.map((v) => String(v).toLowerCase()) : [];
  if (acr.includes(target) || acr.includes('aal2') || acr.includes('aal3') || acr.includes('mfa')) return true;
  if (amr.includes('mfa') || amr.includes('hwk') || amr.includes('otp') || amr.includes('totp') || amr.includes('webauthn')) {
    return true;
  }
  return false;
}

export function createOidcClient({
  issuerUrl,
  clientId,
  clientSecret = '',
  audience = '',
  enforcedMfaAal = '',
  fetchImpl = globalThis.fetch,
  cacheTtlMs = 5 * 60 * 1000,
}) {
  const normalizedIssuer = trimTrailingSlashes(issuerUrl);
  if (!normalizedIssuer) throw new Error('OIDC_ISSUER_URL is required for OIDC authentication.');
  if (!clientId) throw new Error('OIDC_CLIENT_ID is required for OIDC authentication.');

  let discoveryCache = null;
  let discoveryExpiresAt = 0;
  let jwksCache = null;
  let jwksExpiresAt = 0;

  async function discover(force = false) {
    if (!force && discoveryCache && Date.now() < discoveryExpiresAt) return discoveryCache;
    const res = await fetchImpl(`${normalizedIssuer}/.well-known/openid-configuration`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`OIDC discovery failed with HTTP ${res.status}.`);
    const doc = await res.json();
    if (!doc?.authorization_endpoint || !doc?.token_endpoint || !doc?.jwks_uri) {
      throw new Error('OIDC discovery document is missing required endpoints.');
    }
    discoveryCache = doc;
    discoveryExpiresAt = Date.now() + cacheTtlMs;
    return doc;
  }

  async function loadJwks(jwksUri, force = false) {
    if (!force && jwksCache && Date.now() < jwksExpiresAt) return jwksCache;
    const res = await fetchImpl(jwksUri, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`OIDC JWKS fetch failed with HTTP ${res.status}.`);
    const data = await res.json();
    if (!Array.isArray(data?.keys)) throw new Error('OIDC JWKS response is invalid.');
    jwksCache = data.keys;
    jwksExpiresAt = Date.now() + cacheTtlMs;
    return jwksCache;
  }

  async function verifyIdToken(idToken, { expectedNonce, nowSec = Math.floor(Date.now() / 1000) } = {}) {
    if (typeof idToken !== 'string') throw new Error('Missing ID token.');
    const parts = idToken.split('.');
    if (parts.length !== 3) throw new Error('Malformed ID token.');
    const [rawHeader, rawPayload, rawSignature] = parts;
    const header = JSON.parse(fromBase64Url(rawHeader).toString('utf8'));
    const algSpec = ALG_MAP[header?.alg];
    if (!algSpec) throw new Error(`Unsupported ID token algorithm: ${header?.alg ?? 'unknown'}.`);

    const doc = await discover();
    let keys = await loadJwks(doc.jwks_uri, false);
    let jwk = keys.find((k) => (!header.kid || k.kid === header.kid) && (!k.use || k.use === 'sig'));
    if (!jwk && header.kid) {
      keys = await loadJwks(doc.jwks_uri, true);
      jwk = keys.find((k) => k.kid === header.kid && (!k.use || k.use === 'sig'));
    }
    if (!jwk) throw new Error('No matching signing key found in OIDC JWKS.');

    const keyObject = createPublicKey({ key: jwk, format: 'jwk' });
    const signingInput = Buffer.from(`${rawHeader}.${rawPayload}`, 'utf8');
    const signature = fromBase64Url(rawSignature);
    const verified = cryptoVerify(
      algSpec.digest,
      signingInput,
      {
        key: keyObject,
        ...(algSpec.padding ? { padding: algSpec.padding, saltLength: algSpec.saltLength } : {}),
        ...(algSpec.dsaEncoding ? { dsaEncoding: algSpec.dsaEncoding } : {}),
      },
      signature,
    );
    if (!verified) throw new Error('ID token signature verification failed.');

    const claims = JSON.parse(fromBase64Url(rawPayload).toString('utf8'));
    const expectedIssuer = trimTrailingSlashes(doc.issuer || normalizedIssuer);
    const actualIssuer = trimTrailingSlashes(claims.iss);
    if (actualIssuer !== expectedIssuer) throw new Error('ID token issuer mismatch.');

    const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const expectedAudiences = [clientId, audience].filter(Boolean);
    if (!expectedAudiences.some((target) => audList.includes(target))) {
      throw new Error('ID token audience mismatch.');
    }
    if (audList.length > 1 && claims.azp && claims.azp !== clientId) {
      throw new Error('ID token authorized party mismatch.');
    }
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec - 60) {
      throw new Error('ID token has expired.');
    }
    if (typeof claims.nbf === 'number' && claims.nbf > nowSec + 60) {
      throw new Error('ID token is not yet valid.');
    }
    if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 255) {
      throw new Error('ID token is missing a valid subject.');
    }
    if (expectedNonce && claims.nonce !== expectedNonce) {
      throw new Error('ID token nonce mismatch.');
    }
    if (!satisfiesMfaAal(claims, enforcedMfaAal)) {
      throw new Error(`Multi-factor authentication (${enforcedMfaAal}) is required.`);
    }

    return {
      sub: claims.sub,
      email: typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null,
      emailVerified: claims.email_verified === true,
      name: typeof claims.name === 'string' ? claims.name.trim() : null,
      exp: claims.exp,
    };
  }

  async function exchangeCode({ code, codeVerifier, redirectUri }) {
    const doc = await discover();
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: codeVerifier,
    });
    if (clientSecret) form.set('client_secret', clientSecret);
    const res = await fetchImpl(doc.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form.toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`OIDC token exchange failed with HTTP ${res.status}.`);
    const body = await res.json();
    if (typeof body?.id_token !== 'string') throw new Error('OIDC token response did not include an id_token.');
    return body;
  }

  return { discover, verifyIdToken, exchangeCode };
}
