// Pure helpers for the partner portal: read a sign-in sheet (CSV), check each row, build a partner record and sign it
// in the browser. Nothing here touches the page, so the tests run it in Node.
import { canonicalJson } from './canonicalJson.js';

export const SHEET_COLUMNS = ['personId', 'month', 'activity', 'hours'];
const ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

// Reads CSV text with quoted cells, doubled quotes and CRLF line ends. Returns an array of rows of cells.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const char = source.charAt(i);
    if (quoted) {
      if (char === '"' && source.charAt(i + 1) === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source.charAt(i + 1) === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

const normalizeHeader = (name) => name.trim().toLowerCase().replace(/[\s_-]+/g, '');
const HEADER_KEYS = {
  personid: 'personId',
  month: 'month',
  activity: 'activity',
  hours: 'hours',
  activitydescription: 'activityDescription',
  consentreference: 'consentReference',
};

// Turns CSV text into sheet rows. Throws one readable message when a column is missing.
export function readSheet(text) {
  const table = parseCsv(text);
  if (table.length === 0) throw new Error('The file is empty.');
  const header = table[0].map((name) => {
    const normalized = normalizeHeader(name);
    return Object.hasOwn(HEADER_KEYS, normalized) ? new Map(Object.entries(HEADER_KEYS)).get(normalized) : null;
  });
  const missing = SHEET_COLUMNS.filter((name) => !header.includes(name));
  if (missing.length > 0) throw new Error(`The first row must name these columns: ${SHEET_COLUMNS.join(', ')}. Missing: ${missing.join(', ')}.`);
  return table.slice(1).map((cells, index) => {
    // Each cell is paired with its column name first, so no value is ever used as a property name.
    const named = header
      .map((name, column) => [name, (cells.at(column) ?? '').trim()])
      .filter(([name, value]) => name !== null && (SHEET_COLUMNS.includes(name) || value !== ''));
    return { line: index + 2, personId: '', month: '', activity: '', hours: '', ...Object.fromEntries(named) };
  });
}

// Lists what is wrong with a row. A row with problems cannot be approved or signed.
export function rowProblems(row, { activities, maximumHours, activityDescriptions }) {
  const problems = [];
  if (!ID_PATTERN.test(row.personId)) problems.push('Person ID must be 3 to 64 letters, digits or dashes.');
  if (!MONTH_PATTERN.test(row.month)) problems.push('Month must be written YYYY-MM.');
  if (!activities.includes(row.activity)) problems.push(`Activity must be one of: ${activities.join(', ')}.`);
  if (row.activityDescription && Array.isArray(activityDescriptions) && !activityDescriptions.includes(row.activityDescription)) {
    problems.push(`Activity description must be one of: ${activityDescriptions.join(', ')}.`);
  }
  const hours = Number(row.hours);
  if (row.hours === '' || !Number.isInteger(hours) || hours < 0 || hours > maximumHours) problems.push(`Hours must be a whole number from 0 to ${maximumHours}.`);
  return problems;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (text) => DATE_PATTERN.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;

// Exemption rows carry a code and dates only. There is no field for a diagnosis, so none can be sent.
export function exemptionProblems(row, { codes }) {
  const problems = [];
  if (!ID_PATTERN.test(row.personId)) problems.push('Person ID must be 3 to 64 letters, digits or dashes.');
  if (!codes.includes(row.code)) problems.push(`Exemption must be one of: ${codes.join(', ')}.`);
  if (!isRealDate(row.startsOn) || !isRealDate(row.endsOn)) problems.push('Dates must be real dates written YYYY-MM-DD.');
  else if (row.endsOn < row.startsOn) problems.push('The end date is before the start date.');
  return problems;
}

export function buildRecord({ partnerId, row, recordId, issuedAt, program }) {
  const optionalEnvelope = {
    ...(program && program !== 'snap' ? { program } : {}),
    ...(row.consentReference ? { consentReference: row.consentReference } : {}),
  };
  if (row.kind === 'exemption') {
    return {
      schemaVersion: '1.0',
      recordId,
      partnerId,
      personId: row.personId,
      recordType: 'exemption',
      ...optionalEnvelope,
      issuedAt,
      exemption: { code: row.code, startsOn: row.startsOn, endsOn: row.endsOn },
    };
  }
  return {
    schemaVersion: '1.0',
    recordId,
    partnerId,
    personId: row.personId,
    recordType: 'hours',
    ...optionalEnvelope,
    issuedAt,
    hours: {
      month: row.month,
      activity: row.activity,
      ...(row.activityDescription ? { activityDescription: row.activityDescription } : {}),
      hours: Number(row.hours),
    },
  };
}

// A batch id is fixed when the sheet is loaded, so sending the same row twice is refused as a duplicate and never counted twice.
export function newBatchId(now = new Date(), randomHex = () => crypto.getRandomValues(new Uint8Array(3)).reduce((text, byte) => text + byte.toString(16).padStart(2, '0'), '')) {
  const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, '');
  return `imp-${stamp}-${randomHex()}`;
}

export const recordIdFor = (batchId, line) => `${batchId}-r${line}`;

const toBytes = (base64) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

// Reads the private key file written by `node scripts/partner-sign.js keys NAME`. The key stays in memory.
const PEM_DASHES = '-----';

export async function importPrivateKey(pem) {
  const lines = String(pem).trim().split(/\r?\n/);
  const begin = `${PEM_DASHES}BEGIN PRIVATE KEY${PEM_DASHES}`;
  const end = `${PEM_DASHES}END PRIVATE KEY${PEM_DASHES}`;
  if (lines.length < 3 || lines[0].trim() !== begin || lines[lines.length - 1].trim() !== end) {
    throw new Error('That file is not a private key. Use the .key file made by partner-sign.js.');
  }
  const unreadable = 'This browser could not read that key. It must be an Ed25519 key, and the browser must support Ed25519 signing.';
  let bytes = null;
  try {
    bytes = toBytes(lines.slice(1, -1).join('').replace(/\s+/g, ''));
  } catch {
    throw new Error(unreadable);
  }
  const key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'Ed25519' }, false, ['sign']).catch(() => null);
  if (key === null) throw new Error(unreadable);
  return key;
}

export async function signRecord(privateKey, record) {
  const signature = await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, new TextEncoder().encode(canonicalJson(record)));
  return { record, signature: toBase64(new Uint8Array(signature)) };
}
