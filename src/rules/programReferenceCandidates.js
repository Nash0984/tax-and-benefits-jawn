import { readFileSync } from 'node:fs';
import { evidenceHash } from './partnerEvaluationSnapshot.js';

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
