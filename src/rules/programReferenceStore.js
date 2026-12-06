import { readFileSync } from 'node:fs';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { PROGRAM_REFERENCES } from './programReferenceData.js';

export const validPolicyDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

// This order also binds the exact-match SQL query below.
export const programReferenceSelector = (program, { key, layer, jurisdiction, basis }) =>
  [program, key, layer, jurisdiction, basis];

const registryUrl = new URL('../../rules/parameter-candidates/index.json', import.meta.url);
export function loadParameterCandidates() {
  const index = JSON.parse(readFileSync(registryUrl, 'utf8'));
  return index.sources.map(({ file, ...source }) => {
    if (!/^[a-z0-9-]+\.json$/.test(file)) throw new TypeError('Invalid program-parameter candidate path.');
    const records = JSON.parse(readFileSync(new URL(file, registryUrl), 'utf8'));
    if (!Array.isArray(records) || records.length !== source.rows || evidenceHash(records) !== source.contentHash) {
      throw new TypeError('Program-parameter candidate data does not match its import index.');
    }
    return { ...source, records };
  });
}

function validAuthority(authority) {
  try {
    const url = new URL(authority.url);
    return url.protocol === 'https:' && !url.username && !url.password
      && [authority.authority, authority.citation].every((part) => typeof part === 'string' && part.length > 3);
  } catch { return false; }
}

const referenceValueCount = {
  'state-plan-income-authority': 3,
  'monthly-gross-cents': 8,
  'last-30-days-gross-cents': 6,
  'federal-poverty-percent': 1,
  'annual-household-cents': 9,
  'tax-year-magi-cents': 2,
  'tax-year-state-tax-forgiveness': 1,
  'tax-year-local-wage-tax-withholding-cents': 1,
  'verified-program-participation': 1,
  'cumulative-months': 1,
  'monthly-countable-cents': 1,
};

function validReference(reference) {
  return reference && ['id', 'program', 'key', 'layer', 'jurisdiction', 'basis'].every((field) => typeof reference[field] === 'string')
    && /^[a-z0-9-]+$/.test(reference.id)
    && /^[A-Z_]+$/.test(reference.program)
    && /^[a-z-]+$/.test(reference.key) && /^[a-z0-9-]+$/.test(reference.basis)
    && ['federal', 'federal-area', 'state', 'city'].includes(reference.layer)
    && /^[A-Z-]+$/.test(reference.jurisdiction) && (reference.layer === 'federal') === (reference.jurisdiction === 'US')
    && validPolicyDate(reference.from) && validPolicyDate(reference.through) && reference.from <= reference.through
    && Array.isArray(reference.values) && reference.values.length === referenceValueCount[reference.basis]
    && reference.values.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000)
    && validAuthority(reference.authority);
}

export function validateProgramReferences(references) {
  if (!Array.isArray(references)) throw new TypeError('Expected a list of verified program references.');
  const ids = new Set();
  for (const reference of references) {
    if (!validReference(reference)) throw new TypeError(`Invalid verified program reference: ${reference?.id ?? '(missing ID)'}.`);
    if (ids.has(reference.id)) throw new TypeError(`Duplicate verified program reference ID: ${reference.id}.`);
    ids.add(reference.id);
  }
}

export function createProgramReferenceStore(db, { references = PROGRAM_REFERENCES, candidates = loadParameterCandidates() } = {}) {
  validateProgramReferences(references);
  db.exec(`
    CREATE TABLE IF NOT EXISTS program_parameter_candidate_batches (
      id TEXT PRIMARY KEY, content_hash TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS verified_program_references (
      id TEXT PRIMARY KEY, program TEXT NOT NULL, parameter TEXT NOT NULL, layer TEXT NOT NULL,
      jurisdiction TEXT NOT NULL, basis TEXT NOT NULL, effective_from TEXT NOT NULL, effective_to TEXT NOT NULL,
      content_hash TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS verified_program_reference_scope ON verified_program_references
      (program, parameter, layer, jurisdiction, basis, effective_from, effective_to);
  `);
  const candidateById = db.prepare('SELECT content_hash, payload FROM program_parameter_candidate_batches WHERE id=?');
  const insertCandidates = db.prepare('INSERT INTO program_parameter_candidate_batches VALUES (?,?,?)');
  const byId = db.prepare('SELECT content_hash, payload FROM verified_program_references WHERE id=?');
  const insert = db.prepare('INSERT INTO verified_program_references VALUES (?,?,?,?,?,?,?,?,?,?)');
  const fingerprint = ({ payload }) => evidenceHash(JSON.parse(payload));
  function retain(prior, id, value, save) {
    const hash = evidenceHash(value);
    const existing = prior.get(id);
    if (!existing) return save(hash, JSON.stringify(value));
    if (existing.content_hash !== hash || fingerprint(existing) !== hash) {
      throw new TypeError(`Program parameter ${id} changed without a new version.`);
    }
  }
  withTransaction(db, () => {
    for (const candidate of candidates) {
      const id = `${candidate.repository}:${candidate.revision}:${candidate.path}`;
      retain(candidateById, id, candidate, (hash, payload) => insertCandidates.run(id, hash, payload));
    }
    for (const reference of references) {
      const { id, program, key, layer, jurisdiction, basis, from, through } = reference;
      retain(byId, id, reference, (hash, payload) => insert.run(id, program, key, layer, jurisdiction, basis, from, through, hash, payload));
    }
  });
  // These reviewed bootstrap records are distinct from the retained archive.
  // Publisher-managed releases can replace a selector outside this base store.
  const published = new Map(references.map((row) => [row.id, evidenceHash(row)]));
  function reviewedReferences() {
    return [...published].map(([id, hash]) => {
      const row = byId.get(id);
      if (!row || row.content_hash !== hash || fingerprint(row) !== hash) {
        throw new TypeError('Reviewed program reference integrity check failed.');
      }
      return JSON.parse(row.payload);
    });
  }
  const select = db.prepare(`SELECT id,content_hash,payload FROM verified_program_references
    WHERE program=? AND parameter=? AND layer=? AND jurisdiction=? AND basis=?`);
  function resolve(program, selector, date) {
    if (!validPolicyDate(date)) return { status: 'invalid_date' };
    const matching = select.all(...programReferenceSelector(program, selector))
      .filter((row) => published.has(row.id));
    if (!matching.length) return { status: 'missing_reference' };
    const records = [];
    for (const row of matching) {
      if (published.get(row.id) !== row.content_hash || fingerprint(row) !== row.content_hash) return { status: 'invalid_reference' };
      const reference = JSON.parse(row.payload);
      if (reference.program !== program || Object.entries(selector).some(([key, value]) => reference[key] !== value)) {
        return { status: 'invalid_reference' };
      }
      if (reference.from <= date && date <= reference.through) records.push({ ...reference, contentHash: row.content_hash });
    }
    if (records.length > 1) return { status: 'ambiguous' };
    if (records.length === 1) return { status: 'available', reference: records[0] };
    return { status: 'outside_period' };
  }
  function staged() {
    const batches = db.prepare('SELECT content_hash,payload FROM program_parameter_candidate_batches ORDER BY id').all();
    if (batches.some((row) => fingerprint(row) !== row.content_hash)) throw new TypeError('Program parameter candidate integrity check failed.');
    return { status: 'candidate_only', batches: batches.map((row) => JSON.parse(row.payload)) };
  }
  return { resolve, staged, reviewedReferences };
}
