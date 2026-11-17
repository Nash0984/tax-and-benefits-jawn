import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const vagueLabel = /(?:^|\s)workspaces?(?=\s|[.,!?;:]|$)/i;
const technicalValues = new Set(['workspace', 'workspaces']);
function files(directory) {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    if (['auth-build', 'uswds-build'].includes(entry.name)) return [];
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? files(path) : /\.(jsx?|html)$/.test(path) ? [path] : [];
  });
}

test('interface labels and server messages name tasks rather than workspaces', () => {
  const violations = [];
  for (const path of [...files('public'), ...files('frontend'), ...files('src')]) {
    const source = readFileSync(join(root, path), 'utf8');
    if (path.endsWith('.html')) {
      const text = source.replace(/<[^>]+>/g, ' ');
      if (vagueLabel.test(text)) violations.push(path);
      for (const match of source.matchAll(/(?:aria-label|title|alt)="([^"]*)"/g)) {
        if (vagueLabel.test(match[1])) violations.push(`${path}: ${match[1]}`);
      }
    } else {
      // Examine authored copy, not identifiers, API paths, CSS classes, or
      // compatibility status codes. Bare technical values are not labels.
      for (const match of source.matchAll(/(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) {
        const value = match[2];
        if (!technicalValues.has(value) && vagueLabel.test(value)) {
          violations.push(`${path}: ${value.slice(0, 160)}`);
        }
      }
    }
  }
  assert.deepEqual(violations, []);
});
