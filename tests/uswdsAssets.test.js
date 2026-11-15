import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { buildUswdsAssets } from '../scripts/build-uswds.js';
import { startTestServer } from './helpers/startTestServer.js';

test('official USWDS assets and font/icon licenses are reproduced without a CDN', () => {
  const directory = mkdtempSync(join(tmpdir(), 'uswds-assets-'));
  try {
    const output = join(directory, 'assets');
    assert.equal(buildUswdsAssets(output), '3.14.0');
    const css = readFileSync(join(output, 'css/uswds.min.css'), 'utf8');
    assert.match(css, /uswds v3\.14\.0/);
    assert.match(css, /\.usa-button/);
    assert.match(css, /\.usa-select/);
    const references = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)]
      .map((match) => match[1]).filter((value) => !value.startsWith('data:'));
    assert.ok(references.length > 0);
    for (const reference of new Set(references)) {
      assert.ok(!/^(https?:)?\/\//.test(reference), `Unexpected external asset: ${reference}`);
      assert.ok(existsSync(resolve(output, 'css', reference)), `Missing USWDS asset: ${reference}`);
    }
    assert.match(readFileSync(join(output, 'LICENSE.txt'), 'utf8'), /public domain/);
    assert.match(readFileSync(join(output, 'OFL-1.1.txt'), 'utf8'), /SIL OPEN FONT LICENSE Version 1.1/);
    assert.match(readFileSync(join(output, 'APACHE-2.0.txt'), 'utf8'), /Apache License/);
    assert.equal(existsSync(join(output, 'img/material-icons')), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the real static server serves official CSS, fonts, icons and notices with correct MIME types', async (t) => {
  buildUswdsAssets();
  const app = await startTestServer({ signedIn: false });
  t.after(() => app.close());
  for (const [path, type] of [
    ['/uswds-build/css/uswds.min.css', 'text/css'],
    ['/uswds-build/fonts/source-sans-pro/sourcesanspro-regular-webfont.woff2', 'font/woff2'],
    ['/uswds-build/img/usa-icons/expand_more.svg', 'image/svg+xml'],
    ['/uswds-build/OFL-1.1.txt', 'text/plain'],
  ]) {
    const result = await app.call(path);
    assert.equal(result.status, 200, path);
    assert.ok(result.headers.get('content-type').startsWith(type), path);
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
  }
});
