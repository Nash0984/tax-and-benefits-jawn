import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AppError } from '../errors.js';

export const AUTHORITY_REGISTER_SOURCE = Object.freeze({
  fileId: '1lH0aXOwHta1eTJvcgYuZIHIE1Z5fAe7m',
  fileName: 'SNAP_Medicaid_Master_Register - Legal Authorities.csv',
  modifiedAt: '2026-10-07T19:18:27.330Z',
  sha256: '427e00469875e25f33ca00a7722ad087c8e37425d9b2d1ee8330157a2e7303af',
});

const HEADERS = Object.freeze([
  'citation', 'program', 'jurisdiction', 'topic', 'status', 'notes',
  'verification_tier', 'primary_source_url', 'url_verification_note', 'baseline_relationship',
]);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS = 1000;
const MAX_CELL_LENGTH = 20000;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const fail = (code, message) => { throw new AppError(500, code, message); };

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let quoteClosed = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        quoteClosed = true;
      } else {
        cell += character;
      }
    } else if (character === ',' || character === '\n' || character === '\r') {
      if (character === ',') row.push(cell);
      else {
        row.push(cell.replace(/\r$/, ''));
        if (row.some((value) => value !== '')) rows.push(row);
        row = [];
        if (character === '\r' && text[index + 1] === '\n') index += 1;
      }
      cell = '';
      quoteClosed = false;
    } else if (character === '"') {
      if (cell || quoteClosed) fail('authority_seed_invalid', 'The source register has malformed CSV quoting.');
      quoted = true;
    } else {
      if (quoteClosed) fail('authority_seed_invalid', 'The source register has characters after a closing CSV quote.');
      cell += character;
    }
  }
  if (quoted) fail('authority_seed_invalid', 'The source register ends inside a quoted CSV field.');
  if (cell || row.length) {
    row.push(cell);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  return rows;
}

function loadSeed() {
  const content = readFileSync(new URL('./data/snap-medicaid-authorities.csv', import.meta.url), 'utf8');
  if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
    fail('authority_seed_invalid', 'The source register exceeds the accepted import size.');
  }
  const actualHash = sha256(content);
  if (actualHash !== AUTHORITY_REGISTER_SOURCE.sha256) {
    fail('authority_seed_hash_mismatch', 'The source register changed. Preserve the existing snapshot and prepare a reviewed new version.');
  }
  const rows = parseCsv(content.replace(/^\uFEFF/, ''));
  const headers = rows.shift();
  if (!headers || headers.length !== HEADERS.length || headers.some((value, index) => value !== HEADERS[index])) {
    fail('authority_seed_invalid', 'The source register columns do not match the expected source format.');
  }
  if (!rows.length || rows.length > MAX_RECORDS || rows.some((record) => record.length !== HEADERS.length
    || record.some((value) => value.length > MAX_CELL_LENGTH))) {
    fail('authority_seed_invalid', 'The source register contains an invalid row count or field length.');
  }
  return rows.map((values, index) => {
    const data = Object.fromEntries(HEADERS.map((header, column) => [header, values[column]]));
    const sourceRow = index + 2;
    const sourceRecordHash = sha256(JSON.stringify(data));
    const sourceRecordKey = sha256(`${AUTHORITY_REGISTER_SOURCE.fileId}\u0000${sourceRow}`);
    const id = sha256(`${sourceRecordKey}\u0000${actualHash}`);
    return { id, sourceRecordKey, sourceRow, sourceRecordHash, ...data };
  });
}

export const authorityRegisterSeedRecords = Object.freeze(loadSeed());
