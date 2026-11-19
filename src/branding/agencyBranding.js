import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';

const BRAND_MODES = new Set(['jawn', 'cobrand', 'white']);
const HEX_COLOR = /^#[\da-fA-F]{6}$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_LOGO_BYTES = 32 * 1024;
const MAX_HISTORY = 25;

function invalid(message) {
  return new AppError(400, 'invalid_agency_branding', message);
}

function contrastOnWhite(hex) {
  const channels = hex.slice(1).match(/../g).map((part) => Number.parseInt(part, 16) / 255);
  const luminance = channels.map((channel) => (channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  return 1.05 / (luminance + 0.05);
}

function validateLogo(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !value.startsWith('data:image/png;base64,')) {
    throw invalid('Upload a PNG logo or clear the current logo.');
  }
  const encoded = value.slice('data:image/png;base64,'.length);
  if (!encoded || encoded.length > Math.ceil(MAX_LOGO_BYTES / 3) * 4
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw invalid('The PNG logo must be no larger than 32 KB.');
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > MAX_LOGO_BYTES || bytes.toString('base64') !== encoded
    || bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)
    || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw invalid('The uploaded file is not a valid PNG logo.');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > 2048 || height > 1024) {
    throw invalid('Logo dimensions must be at most 2048 by 1024 pixels.');
  }
  return value;
}

function normalizeIdentity(value) {
  const fields = [
    'mode', 'agencyDisplayName', 'productName', 'themeId', 'primaryColor',
    'accentColor', 'jawnAttribution', 'logoDataUrl',
  ];
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== fields.length
    || Object.keys(value).some((key) => !fields.includes(key))) {
    throw invalid('Provide only the supported branding fields.');
  }
  if (!BRAND_MODES.has(value.mode)) throw invalid('Choose a supported presentation mode.');
  for (const key of ['agencyDisplayName', 'productName']) {
    if (typeof value[key] !== 'string' || !value[key].trim() || value[key].trim().length > 100) {
      throw invalid('Agency and service names must each be 1 to 100 characters.');
    }
  }
  if (value.themeId !== 'agency-colors-v1') throw invalid('Choose the supported agency color theme.');
  for (const key of ['primaryColor', 'accentColor']) {
    if (typeof value[key] !== 'string' || !HEX_COLOR.test(value[key])) {
      throw invalid('Theme colors must be six-digit hexadecimal values.');
    }
  }
  if (contrastOnWhite(value.primaryColor) < 4.5) {
    throw invalid('The primary color must have at least 4.5:1 contrast on white.');
  }
  if (typeof value.jawnAttribution !== 'boolean') {
    throw invalid('Choose whether to show the optional JAWN attribution.');
  }
  if (value.mode === 'white' && value.jawnAttribution) {
    throw invalid('JAWN attribution must be off in fully white-label mode.');
  }
  return Object.freeze({
    mode: value.mode,
    agencyDisplayName: value.agencyDisplayName.trim(),
    productName: value.productName.trim(),
    themeId: value.themeId,
    primaryColor: value.primaryColor.toUpperCase(),
    accentColor: value.accentColor.toUpperCase(),
    jawnAttribution: value.jawnAttribution,
    logoDataUrl: validateLogo(value.logoDataUrl),
  });
}

function revisionSummary(row) {
  const identity = JSON.parse(row.identity_json);
  return {
    version: row.version,
    mode: identity.mode,
    agencyDisplayName: identity.agencyDisplayName,
    productName: identity.productName,
    themeId: identity.themeId,
    primaryColor: identity.primaryColor,
    accentColor: identity.accentColor,
    jawnAttribution: identity.jawnAttribution,
    hasLogo: Boolean(identity.logoDataUrl),
    createdAt: row.created_at,
    createdBy: row.created_by,
  };
}

export function createAgencyBranding({ db, agencyId, agencyDisplayName, branding, clock = () => new Date() }) {
  if (!db || typeof agencyId !== 'string' || !agencyDisplayName || !branding) {
    throw new TypeError('Agency branding needs its own database, agency ID, name, and theme.');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS agency_branding_versions (
      agency_id TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version >= 1),
      identity_json TEXT NOT NULL CHECK (length(identity_json) <= 65536),
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL,
      PRIMARY KEY (agency_id, version)
    );
  `);

  const now = () => clock().toISOString();
  const currentRow = () => db.prepare(`
    SELECT version, identity_json, created_at, created_by
    FROM agency_branding_versions
    WHERE agency_id = ?
    ORDER BY version DESC
    LIMIT 1
  `).get(agencyId);

  if (!currentRow()) {
    const initial = normalizeIdentity({
      mode: 'white',
      agencyDisplayName,
      productName: 'Benefits and Services',
      themeId: 'agency-colors-v1',
      primaryColor: branding.primaryColor,
      accentColor: branding.accentColor,
      jawnAttribution: false,
      logoDataUrl: null,
    });
    db.prepare(`
      INSERT INTO agency_branding_versions (agency_id, version, identity_json, created_at, created_by)
      VALUES (?, 1, ?, ?, 'system-default')
    `).run(agencyId, JSON.stringify(initial), now());
  }

  function publicIdentity() {
    const row = currentRow();
    const identity = JSON.parse(row.identity_json);
    const brandName = identity.mode === 'jawn' ? 'JAWN' : identity.agencyDisplayName;
    const brandTitle = `${brandName} · ${identity.productName}`;
    return {
      ...identity,
      version: row.version,
      brandName,
      brandTitle,
      logoUrl: identity.logoDataUrl ?? (identity.mode === 'jawn' ? '/logo.svg' : null),
      attributionText: identity.jawnAttribution ? 'Powered by JAWN' : '',
    };
  }

  function history() {
    return db.prepare(`
      SELECT version, identity_json, created_at, created_by
      FROM agency_branding_versions
      WHERE agency_id = ?
      ORDER BY version DESC
      LIMIT ?
    `).all(agencyId, MAX_HISTORY).map(revisionSummary);
  }

  function write(identity, expectedVersion, actor, event) {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      throw invalid('Refresh the current branding before saving.');
    }
    if (typeof actor !== 'string' || !actor || actor.length > 160) {
      throw new TypeError('A verified administrator is required to save branding.');
    }
    return withTransaction(db, () => {
      if (!verifyAuditLog(db).ok) {
        throw new AppError(503, 'agency_audit_unavailable', 'Branding changes are paused until this agency audit history can be verified.');
      }
      const previous = currentRow();
      if (previous.version !== expectedVersion) {
        throw new AppError(409, 'agency_branding_changed', 'Branding changed in another session. Refresh before saving.');
      }
      const previousIdentity = JSON.parse(previous.identity_json);
      if (JSON.stringify(previousIdentity) === JSON.stringify(identity)) {
        return publicIdentity();
      }
      const version = previous.version + 1;
      const at = now();
      db.prepare(`
        INSERT INTO agency_branding_versions (agency_id, version, identity_json, created_at, created_by)
        VALUES (?, ?, ?, ?, ?)
      `).run(agencyId, version, JSON.stringify(identity), at, actor);
      const changedFields = Object.keys(identity).filter((key) => key !== 'logoDataUrl'
        && identity[key] !== previousIdentity[key]);
      if (identity.logoDataUrl !== previousIdentity.logoDataUrl) changedFields.push('logoDataUrl');
      appendAudit(db, {
        actor,
        event,
        details: {
          agencyId,
          previousVersion: previous.version,
          version,
          mode: identity.mode,
          changedFields,
          logoSha256: identity.logoDataUrl
            ? createHash('sha256').update(identity.logoDataUrl).digest('hex')
            : null,
        },
        at,
      });
      return publicIdentity();
    });
  }

  function update(input, actor) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('Provide branding settings.');
    const { version, ...values } = input;
    const identity = normalizeIdentity(values);
    return write(identity, version, actor, 'agency.branding.updated');
  }

  function restore(input, actor) {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).sort().join(',') !== 'expectedVersion,version') {
      throw invalid('Choose a previous version to restore.');
    }
    if (!Number.isSafeInteger(input.version) || input.version < 1) throw invalid('Choose a valid previous version.');
    const source = db.prepare(`
      SELECT identity_json FROM agency_branding_versions
      WHERE agency_id = ? AND version = ?
    `).get(agencyId, input.version);
    if (!source) throw new AppError(404, 'agency_branding_version_not_found', 'That branding version is no longer available.');
    const identity = normalizeIdentity(JSON.parse(source.identity_json));
    return write(identity, input.expectedVersion, actor, 'agency.branding.restored');
  }

  return Object.freeze({ get: publicIdentity, history, update, restore });
}
