import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRuleSets } from '../../src/calculation/snapRules.js';
import { checkAbawdRules } from '../../src/partners/abawdRules.js';
import { openDatabase } from '../../src/database/openDatabase.js';
import { createDocumentStore } from '../../src/documents/documentStore.js';
import { createEmployerRecordSource } from '../../src/income/employerRecordSource.js';
import { seedSampleCases } from '../../src/seed/seedSampleCases.js';
import { createServer } from '../../src/server/createServer.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = (...parts) => JSON.parse(readFileSync(join(root, ...parts), 'utf8'));

export async function startTestServer() {
  const db = openDatabase(':memory:');
  const uploads = mkdtempSync(join(tmpdir(), 'income-uploads-'));
  const fixedClock = () => new Date('2026-11-06T15:00:00Z');
  seedSampleCases(db, readJson('sample', 'cases.json'), { clock: fixedClock });
  const server = createServer({
    db,
    ruleSets: loadRuleSets(join(root, 'rules')),
    abawdRules: checkAbawdRules(readJson('rules', 'abawd', 'abawd-pl119-21.json')),
    partnerApiSpec: readJson('spec', 'abawd-partner-api.openapi.json'),
    options: { agencyName: 'Test Agency', caseworkerName: 'Test Caseworker', helpPhone: '555-0100' },
    employerRecords: createEmployerRecordSource(readJson('sample', 'employer-records.json')),
    documentStore: createDocumentStore(uploads),
    publicDirectory: join(root, 'public'),
    clock: fixedClock,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function call(path, { method = 'GET', body, headers = {}, rawBody } = {}) {
    const init = { method, headers: { ...headers } };
    if (rawBody !== undefined) init.body = rawBody;
    else if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetch(baseUrl + path, init);
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: response.status, json, text, headers: response.headers };
  }

  return {
    db,
    port,
    baseUrl,
    call,
    caseIdFor: (applicationNumber) => db.prepare('SELECT id FROM cases WHERE application_number = ?').get(applicationNumber).id,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      rmSync(uploads, { recursive: true, force: true });
    },
  };
}
