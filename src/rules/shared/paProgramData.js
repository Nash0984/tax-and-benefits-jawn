import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../../errors.js';
import { installedSharedRules, sharedRuleHash } from './release.js';

export const PA_SHARED_RULE_PROGRAMS = Object.freeze(['pace', 'ptrr', 'spbp', 'crdp']);

const fail = (message) => {
  throw new AppError(503, 'platform_pa_shared_rules_invalid', message);
};
const rulesDirectory = fileURLToPath(new URL('../../../rules/shared/', import.meta.url));

export function verifiedPaSharedRuleRecords(release = installedSharedRules()) {
  if (!/^[a-f0-9]{64}$/.test(release.identity.manifestSha256 ?? '')) {
    fail('The Pennsylvania shared-rule source has no verified manifest identity.');
  }
  const programs = new Set(PA_SHARED_RULE_PROGRAMS);
  const entries = release.list({
    jurisdiction: 'PA',
    limit: release.identity.recordCount,
    includeCitations: false,
    includeOrigins: false,
  }).records.filter(({ program }) => programs.has(program));
  const foundPrograms = new Set(entries.map(({ program }) => program));
  if (PA_SHARED_RULE_PROGRAMS.some((program) => !foundPrograms.has(program))) {
    fail('A Pennsylvania shared-rule program is missing from the verified release source.');
  }
  const paths = new Set();
  return entries.map((entry) => {
    const sourcePath = entry.source?.path;
    if (typeof sourcePath !== 'string' || !sourcePath.startsWith('rules/PA/')
      || sourcePath.split('/').some((part) => ['.', '..'].includes(part)) || paths.has(sourcePath)) {
      fail('A Pennsylvania shared-rule source path is invalid or duplicated.');
    }
    paths.add(sourcePath);
    const recordJson = readFileSync(join(rulesDirectory, sourcePath), 'utf8');
    const recordSha256 = sharedRuleHash(recordJson);
    if (recordSha256 !== entry.source.sha256) {
      fail('A Pennsylvania shared-rule source changed after release verification.');
    }
    if (entry.sourceStatus !== 'valid') {
      fail('A Pennsylvania shared-rule record has incomplete or invalid legal source evidence.');
    }
    const record = JSON.parse(recordJson);
    if (record.program !== entry.program || record.jurisdiction !== 'PA' || record.id !== entry.id
      || !Array.isArray(record.origin) || record.origin.length === 0) {
      fail('A Pennsylvania shared-rule record has invalid identity or missing source provenance.');
    }
    return {
      sourcePath,
      recordId: record.id,
      programCode: record.program,
      jurisdictionCode: record.jurisdiction,
      recordSha256,
      recordJson,
    };
  });
}
