import { mkdirSync } from 'node:fs';
import { buildDataset } from './synthetic-dataset/build.mjs';

const args = process.argv.slice(2);
if (args.length > 2) throw new Error('Usage: node scripts/generate-state-test-dataset.mjs [new-output-directory] [copies:1-100]');
mkdirSync('generated-artifacts', { recursive: true });
const result = buildDataset({
  output: args[0] ?? 'generated-artifacts/state-platform-fixtures',
  copies: args[1] === undefined ? 1 : Number(args[1]),
});
console.log(JSON.stringify(result, null, 2));
