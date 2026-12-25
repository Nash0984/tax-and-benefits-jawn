import { join, resolve } from 'node:path';
import { normalizeHostHeader } from '../server/agencyRouter.js';
import { trimSlashes } from '../server/trimTrailingSlashes.js';

const VALID_ENVIRONMENTS = new Set(['development', 'staging', 'production']);
const VALID_STORAGE_BACKENDS = new Set(['filesystem', 'gcs']);
const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/;
const CLOUD_SQL_INSTANCE_PATTERN = /^[a-z][a-z0-9-]{4,61}:[a-z0-9-]+:[a-z0-9-]+$/;

function parseHostnameCandidate(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return normalizeHostHeader(new URL(trimmed).host);
    } catch {
      return null;
    }
  }
  return normalizeHostHeader(trimmed);
}

function parseHostnameList(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const results = [];
  for (const part of raw.split(',')) {
    const normalized = parseHostnameCandidate(part);
    if (!normalized) {
      throw new Error(`Invalid hostname in NEUTRAL_HOSTNAMES: ${part.trim()}`);
    }
    results.push(normalized);
  }
  return results;
}

export function parseRuntimeConfig(env = process.env, { root = process.cwd() } = {}) {
  const isCloudRun = Boolean(env.K_SERVICE);
  const rawPort = env.PORT ?? (isCloudRun ? '8080' : '3000');
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535.');
  }

  const host = (env.HOST ?? (isCloudRun ? '0.0.0.0' : '127.0.0.1')).trim();
  if (!host) {
    throw new Error('HOST must not be empty.');
  }

  const environment = (env.APP_ENV ?? env.NODE_ENV ?? 'development').trim().toLowerCase();
  if (!VALID_ENVIRONMENTS.has(environment)) {
    throw new Error(`APP_ENV must be one of: ${[...VALID_ENVIRONMENTS].join(', ')}.`);
  }

  const storageBackend = (env.DOCUMENT_STORAGE_BACKEND ?? 'filesystem').trim().toLowerCase();
  if (!VALID_STORAGE_BACKENDS.has(storageBackend)) {
    throw new Error(`DOCUMENT_STORAGE_BACKEND must be one of: ${[...VALID_STORAGE_BACKENDS].join(', ')}.`);
  }

  const gcsBucket = env.GCS_DOCUMENT_BUCKET?.trim() || null;
  if (storageBackend === 'gcs') {
    if (!gcsBucket || !BUCKET_NAME_PATTERN.test(gcsBucket)) {
      throw new Error('GCS_DOCUMENT_BUCKET must be a valid Google Cloud Storage bucket name when DOCUMENT_STORAGE_BACKEND=gcs.');
    }
  }

  const cloudSqlInstance = env.CLOUD_SQL_INSTANCE?.trim() || null;
  if (cloudSqlInstance && !CLOUD_SQL_INSTANCE_PATTERN.test(cloudSqlInstance)) {
    throw new Error('CLOUD_SQL_INSTANCE must match project:region:instance.');
  }

  const previewHostname = parseHostnameCandidate(env.DEVELOPMENT_PREVIEW_HOST ?? env.REPLIT_DEV_DOMAIN);
  const publicHost = parseHostnameCandidate(env.PUBLIC_BASE_URL ?? env.CLOUD_RUN_SERVICE_URL);
  const extraNeutralHosts = parseHostnameList(env.NEUTRAL_HOSTNAMES);
  const neutralHostnames = [
    ...new Set([
      'localhost',
      '127.0.0.1',
      '[::1]',
      ...(previewHostname ? [previewHostname] : []),
      ...(publicHost ? [publicHost] : []),
      ...extraNeutralHosts,
    ]),
  ];

  const logFormat = (env.LOG_FORMAT ?? (isCloudRun ? 'json' : 'text')).trim().toLowerCase();
  if (logFormat !== 'json' && logFormat !== 'text') {
    throw new Error('LOG_FORMAT must be json or text.');
  }

  // Rate limit keys are scrambled with this before they are stored.
  const rateLimitSecret = env.RATE_LIMIT_SECRET?.trim() ?? '';
  if ((isCloudRun || environment !== 'development') && rateLimitSecret.length < 32) {
    throw new Error('RATE_LIMIT_SECRET must be set to at least 32 random characters in a hosted environment.');
  }

  return Object.freeze({
    isCloudRun,
    serviceName: env.K_SERVICE?.trim() || 'tax-and-benefits-jawn',
    serviceRevision: env.K_REVISION?.trim() || 'local',
    environment,
    port,
    host,
    trustProxy: env.TRUST_PROXY === 'true' || isCloudRun,
    dataDirectory: resolve(env.DATA_DIRECTORY ?? join(root, 'data')),
    previewHostname,
    neutralHostnames: Object.freeze(neutralHostnames),
    logFormat,
    database: Object.freeze({
      urlConfigured: Boolean(env.DATABASE_URL?.trim() || env.NEON_DATABASE_URL?.trim()),
      cloudSqlInstance,
      sslMode: env.DATABASE_SSL_MODE?.trim() || (isCloudRun && cloudSqlInstance ? 'disable' : 'prefer'),
    }),
    documentStorage: Object.freeze({
      backend: storageBackend,
      gcsBucket,
      gcsPrefix: trimSlashes(env.GCS_DOCUMENT_PREFIX?.trim() || 'agencies'),
    }),
    secretsConfigured: Object.freeze({
      clerkSecretKey: Boolean(env.CLERK_SECRET_KEY?.trim()),
      clerkPublishableKey: Boolean(env.CLERK_PUBLISHABLE_KEY?.trim() || env.VITE_CLERK_PUBLISHABLE_KEY?.trim()),
      sessionSecret: Boolean(env.SESSION_SECRET?.trim()),
      rateLimitSecret: rateLimitSecret.length >= 32,
      resendApiKey: Boolean(env.RESEND_API_KEY?.trim()),
      databaseUrl: Boolean(env.DATABASE_URL?.trim() || env.NEON_DATABASE_URL?.trim()),
    }),
  });
}
