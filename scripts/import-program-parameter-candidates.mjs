import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extractStaticRules } from './portfolio/staticRuleExtraction.js';
import { evidenceHash } from '../src/rules/partnerEvaluationSnapshot.js';

const sources = [
  {
    repository: 'jawnarch', revision: 'a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89',
    path: 'artifacts/jawn-iee/source/api/db/authority/sources/seedProgramParameters.ts',
    file: 'jawnarch-parameters.json', rows: 33,
    sourceHash: 'c76f945505ee85c45150e42f12907be426ad31edb521d8f60f16cabc74829e39',
  },
  {
    repository: 'JAWNmono1', revision: '09aaa591140bddbbc02ff50018860e80388f34c4',
    path: 'api/db/seeds/seedProgramParameters.ts', file: 'jawnmono1-parameters.json', rows: 70,
    sourceHash: '54eae7f934a32f5f4d9cf06654ef661bc88bcd5895b847adb1517bc5fbfd42d4',
  },
];

// Convert only the pinned donor's declarative Medicaid row constructor to
// data. The donor TypeScript, database writes, and migrations never run.
function medicaidStateRow(jurisdictionCode, valuePercent, statutoryCitation, note) {
  if (!/^[A-Z]{2}$/.test(jurisdictionCode) || !Number.isFinite(valuePercent)
    || typeof statutoryCitation !== 'string' || typeof note !== 'string') throw new TypeError('Invalid donor Medicaid row.');
  return { programCode: 'MEDICAID', parameterKey: 'income_limit_pct', policyAnalogKey: 'gov.cms.medicaid.income.income_limit_pct',
    unit: '/1', jurisdictionCode, jurisdictionLayer: 'state', parentJurisdictionCode: 'US',
    valueCents: null, valuePercent, valueText: null, agiBasis: 'gross_annual', statutoryCitation,
    sourcePublication: `CMS Medicaid & CHIP Eligibility Levels FY2026 — ${note}`,
    status: 'approved', effectiveDate: '2025-10-01', expiresAt: null };
}

const args = process.argv.slice(2);
if (args.length !== sources.length) throw new Error('Pass the two exact, pinned seed files in jawnarch and JAWNmono1 order.');
const directory = new URL('../rules/parameter-candidates/', import.meta.url);
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const loaded = await Promise.all(sources.map(async (entry, index) => {
  const text = await readFile(args[index], 'utf8');
  const sourceHash = createHash('sha256').update(text).digest('hex');
  const { constants, unresolved } = await extractStaticRules(text, entry.path, {}, index === 1 ? { medicaidStateRow } : {});
  if (sourceHash !== entry.sourceHash) throw new Error(`Input does not match the pinned ${entry.repository} seed.`);
  if (unresolved.some(({ exportName }) => exportName !== 'logger')) {
    throw new Error(`Did not extract all donor declarations: ${JSON.stringify(unresolved)}`);
  }
  const records = Object.entries(constants).filter(([name]) => name !== 'ALL_ROWS')
    .flatMap(([sourceExport, rows]) => [rows].flat()
      .filter((row) => row?.programCode && row?.parameterKey).map((row) => ({ sourceExport, record: row })));
  if (records.length !== entry.rows) throw new Error(`Unexpected number of records at ${entry.revision}: ${records.length}.`);
  return { entry: { ...entry, contentHash: evidenceHash(records) }, records };
}));
await mkdir(directory, { recursive: true });
for (const { entry, records } of loaded) await writeFile(new URL(entry.file, directory), json(records));
await writeFile(new URL('index.json', directory), json({ sources: loaded.map(({ entry }) => entry) }));
