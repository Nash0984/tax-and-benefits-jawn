import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { AppError } from '../errors.js';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const E164 = /^\+[1-9]\d{7,14}$/;
const EVENT_ID = /^[A-Za-z0-9._:-]{1,200}$/;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function fail(status, code, message) {
  throw new AppError(status, code, message);
}

function parsePublicKey(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const text = value.trim();
    let key;
    if (text.startsWith('-----BEGIN PUBLIC KEY-----')) {
      key = createPublicKey(text);
    } else {
      const der = Buffer.from(text, 'base64');
      if (!der.length || der.toString('base64') !== text) return null;
      key = createPublicKey({
        key: der.length === 32 ? Buffer.concat([ED25519_SPKI_PREFIX, der]) : der,
        format: 'der',
        type: 'spki',
      });
    }
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch {
    return null;
  }
}

function providerEvent(body) {
  let value;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    fail(400, 'invalid_provider_event', 'The provider event is not valid JSON.');
  }
  const data = value?.data;
  const payload = data?.payload;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || typeof data?.id !== 'string' || !EVENT_ID.test(data.id)
    || data.event_type !== 'message.received'
    || typeof payload?.id !== 'string' || !EVENT_ID.test(payload.id)
    || payload.direction !== 'inbound'
    || payload.type !== 'SMS'
    || !Array.isArray(payload.to) || payload.to.length < 1 || payload.to.length > 10
    || payload.to.some((recipient) => !E164.test(recipient?.phone_number ?? ''))) {
    fail(400, 'unsupported_provider_event', 'Only valid inbound SMS events are accepted.');
  }
  return {
    providerEventId: data.id,
    providerMessageId: payload.id,
    destinations: payload.to.map((recipient) => recipient.phone_number),
    text: typeof payload.text === 'string' ? payload.text : null,
  };
}

/**
 * Verifies Telnyx's Ed25519 signature over "<timestamp>|<raw request body>".
 * The returned object omits sender numbers and raw payloads. Message text is
 * passed only in memory to the agency support service, which retains it only
 * when an approved encrypted-content policy is active.
 */
export function verifyTelnyxInboundWebhook({
  body,
  signature,
  timestamp,
  publicKey,
  clock = () => Date.now(),
}) {
  const key = parsePublicKey(publicKey);
  if (!key) fail(503, 'provider_webhook_unavailable', 'Inbound provider events are not configured.');
  if (!Buffer.isBuffer(body) || body.length === 0 || body.length > 64 * 1024) {
    fail(400, 'invalid_provider_event', 'The provider event is empty or too large.');
  }
  if (typeof timestamp !== 'string' || !/^\d{10,11}$/.test(timestamp)
    || typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) {
    fail(401, 'provider_signature_invalid', 'The provider signature is invalid or expired.');
  }
  const signatureBytes = Buffer.from(signature, 'base64');
  const nowMs = clock();
  const signedAtMs = Number(timestamp) * 1000;
  if (signatureBytes.length !== 64 || signatureBytes.toString('base64') !== signature
    || !Number.isFinite(nowMs) || Math.abs(nowMs - signedAtMs) > MAX_CLOCK_SKEW_MS) {
    fail(401, 'provider_signature_invalid', 'The provider signature is invalid or expired.');
  }
  const signedPayload = Buffer.concat([Buffer.from(`${timestamp}|`, 'utf8'), body]);
  let valid = false;
  try {
    valid = verifySignature(null, signedPayload, key, signatureBytes);
  } catch {
    valid = false;
  }
  if (!valid) fail(401, 'provider_signature_invalid', 'The provider signature is invalid or expired.');
  return providerEvent(body);
}

export function isE164PhoneNumber(value) {
  return typeof value === 'string' && E164.test(value);
}
