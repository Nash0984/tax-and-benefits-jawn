import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AGENCY_PACKS_DIR = fileURLToPath(new URL('../../config/agency-packs/', import.meta.url));
const JURISDICTION_CODE = /^[a-z0-9][a-z0-9_-]{0,31}$/i;

let coreCache = null;
const packCache = new Map();

export function hasAgencyPack(jurisdictionCode, packsDir = AGENCY_PACKS_DIR) {
  if (typeof jurisdictionCode !== 'string' || !JURISDICTION_CODE.test(jurisdictionCode.trim())) {
    return false;
  }
  const slug = jurisdictionCode.trim().toLowerCase();
  if (slug === 'core') return false;
  return existsSync(join(packsDir, `${slug}.json`));
}

export function loadCoreAgencyPack(packsDir = AGENCY_PACKS_DIR) {
  if (packsDir === AGENCY_PACKS_DIR && coreCache) return coreCache;
  const raw = JSON.parse(readFileSync(join(packsDir, 'core.json'), 'utf8'));
  if (raw.schemaVersion !== 1 || !Array.isArray(raw.steps) || !Array.isArray(raw.coreFields)) {
    throw new TypeError('The core agency pack is invalid.');
  }
  if (packsDir === AGENCY_PACKS_DIR) coreCache = raw;
  return raw;
}

export function loadAgencyPack(jurisdictionCode, packsDir = AGENCY_PACKS_DIR) {
  if (!hasAgencyPack(jurisdictionCode, packsDir)) return null;
  const slug = jurisdictionCode.trim().toLowerCase();
  const cacheKey = `${packsDir}:${slug}`;
  if (packCache.has(cacheKey)) return packCache.get(cacheKey);
  const pack = JSON.parse(readFileSync(join(packsDir, `${slug}.json`), 'utf8'));
  if (pack.schemaVersion !== 1 || typeof pack.jurisdictionCode !== 'string'
    || typeof pack.programs !== 'object' || Array.isArray(pack.programs)) {
    throw new TypeError(`The agency pack for ${slug} is invalid.`);
  }
  packCache.set(cacheKey, pack);
  return pack;
}

export function listAgencyPacks(packsDir = AGENCY_PACKS_DIR) {
  if (!existsSync(packsDir)) return [];
  return readdirSync(packsDir)
    .filter((entry) => entry.endsWith('.json') && entry !== 'core.json')
    .sort()
    .map((entry) => loadAgencyPack(entry.slice(0, -'.json'.length), packsDir))
    .filter(Boolean);
}
