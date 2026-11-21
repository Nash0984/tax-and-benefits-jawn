import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

// jawnarch a68b9b4: jawn_vita_efile_diy's outbound contract and jawn_iee's
// inbound boundary (not the separate IEE → VITA draft contract).
export const CONTRACT_ID = 'jawn.vita-iee-benefit-screening.v1';
export const VERSION = '1.0.0';
export const SOURCE = 'jawn_vita_efile_diy';
export const TARGET = 'jawn_iee';
export const PURPOSE = 'VITA_FTI_TO_BENEFITS_CROSS_ENROLLMENT';
export const VALIDITY_MS = 24 * 60 * 60 * 1000;
export const NOTICE_VERSION = 'vita-benefit-screening-test-v1';
const WINDOW_MS = 300_000;

export function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function referralId(tenantId, sessionId, consentId) {
  return `vita_ref_${digest([tenantId, sessionId, consentId, VERSION].join('\0')).slice(0, 48)}`;
}

function signature(secret, timestamp, nonce, body) {
  return createHmac('sha256', secret).update(`${timestamp}.${nonce}.`).update(body).digest();
}

export function signedReferral(referral, secret, now) {
  const body = Buffer.from(JSON.stringify({ referral }));
  const timestamp = String(now.getTime());
  const nonce = randomUUID();
  return {
    body,
    headers: {
      'content-type': 'application/json',
      'x-jawn-product': SOURCE,
      'x-jawn-timestamp': timestamp,
      'x-jawn-nonce': nonce,
      'x-jawn-signature': signature(secret, timestamp, nonce, body).toString('hex'),
    },
  };
}

export function authenticReferral({ headers, body }, secret, now) {
  const timestamp = headers['x-jawn-timestamp'];
  const nonce = headers['x-jawn-nonce'];
  const supplied = headers['x-jawn-signature'];
  return Buffer.isBuffer(body) && body.length <= 8192
    && headers['x-jawn-product'] === SOURCE
    && typeof timestamp === 'string' && /^\d{13}$/.test(timestamp)
    && Math.abs(now.getTime() - Number(timestamp)) <= WINDOW_MS
    && typeof nonce === 'string' && /^[a-f0-9-]{36}$/.test(nonce)
    && typeof supplied === 'string' && /^[a-f0-9]{64}$/.test(supplied)
    && timingSafeEqual(Buffer.from(supplied, 'hex'), signature(secret, timestamp, nonce, body));
}

const REQUIRED = new Set([
  'contractVersion', 'referralId', 'consentId', 'consentCapturedAt', 'expiresAt', 'purpose',
  'sourceProduct', 'targetProduct', 'taxpayerSubjectReference', 'tenantId', 'jurisdictionCode',
  'taxYear', 'annualIncome', 'householdSize',
]);
const OPTIONAL = new Set(['children', 'adults', 'hasElderlyMember']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const identifier = (value, pattern) => typeof value === 'string' && pattern.test(value);
const timestamp = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export function parseReferral(body) {
  let input;
  try { input = JSON.parse(body.toString('utf8')); } catch { return null; }
  const value = input?.referral;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(input).length !== 1
    || Object.keys(value).some((key) => !REQUIRED.has(key) && !OPTIONAL.has(key))
    || [...REQUIRED].some((key) => !Object.hasOwn(value, key))
    || value.contractVersion !== VERSION || value.purpose !== PURPOSE
    || value.sourceProduct !== SOURCE || value.targetProduct !== TARGET
    || !identifier(value.referralId, /^vita_ref_[a-f0-9]{48}$/)
    || !identifier(value.consentId, UUID)
    || typeof value.taxpayerSubjectReference !== 'string'
    || !value.taxpayerSubjectReference.startsWith('vita_session:')
    || !UUID.test(value.taxpayerSubjectReference.slice('vita_session:'.length))
    || !identifier(value.tenantId, /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/)
    || !identifier(value.jurisdictionCode, /^[A-Z]{2}$/)
    || !timestamp(value.consentCapturedAt) || !timestamp(value.expiresAt)
    || !integer(value.taxYear, 2020, 2100)
    || !Number.isFinite(value.annualIncome) || value.annualIncome < 0 || value.annualIncome > 12_000_000
    || !integer(value.householdSize, 1, 50)
    || (Object.hasOwn(value, 'children') && !integer(value.children, 0, value.householdSize))
    || (Object.hasOwn(value, 'adults') && (!Array.isArray(value.adults)
      || value.adults.length + (value.children ?? 0) > value.householdSize
      || value.adults.some((adult) => !adult || typeof adult !== 'object' || Array.isArray(adult)
        || Object.keys(adult).length !== 1 || !integer(adult.age, 18, 130))))
    || (Object.hasOwn(value, 'hasElderlyMember') && typeof value.hasElderlyMember !== 'boolean')) return null;
  return value;
}
