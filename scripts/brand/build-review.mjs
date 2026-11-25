// Build every generated input before the expanded comparison and its checks.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const steps = [
  'build-history.mjs',
  'build-kit.mjs',
  'build-expanded-review.mjs',
];

for (const step of steps) {
  execFileSync(process.execPath, [`scripts/brand/${step}`], {
    cwd: root,
    stdio: 'inherit',
  });
}
