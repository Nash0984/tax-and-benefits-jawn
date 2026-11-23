import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { inspectUiReachability } from '../scripts/repository/uiReachability.js';

async function fixture(files, check) {
  const root = await mkdtemp(join(tmpdir(), 'ui-reachability-'));
  try {
    await mkdir(join(root, 'frontend'));
    for (const [path, contents] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), contents);
    }
    await check(await inspectUiReachability(root));
  } finally { await rm(root, { recursive: true, force: true }); }
}
const entry = '<script type="module" src="/entry.js"></script>';

test('follows used exported arrow renderers and detects disconnected UI modules', async () => {
  await fixture({
    'public/staff-auth.html': entry,
    'public/entry.js': "import {renderForm} from './form.js'; renderForm();",
    'public/form.js': "export const renderForm=()=>{document.body.replaceChildren('form')};",
    'public/lost.js': "export function orphan(){document.body.replaceChildren('lost')}",
  }, (report) => {
    assert.deepEqual(report.disconnectedModules, ['public/lost.js']);
    assert.deepEqual(report.unreferencedRendererCandidates.map((item) => item.name), ['orphan']);
  });
});
test('mutually referencing unused renderers do not falsely become reachable', async () => {
  await fixture({
    'public/staff-auth.html': entry,
    'public/entry.js': "function renderA(){renderB()} function renderB(){renderA()}",
  }, (report) => assert.deepEqual(report.unreferencedRendererCandidates.map((item) => item.name).sort(), ['renderA', 'renderB']));
});
test('a served but unlinked page is distinct from disconnected code and Clerk-shadowed local auth', async () => {
  await fixture({
    'public/staff-auth.html': entry, 'public/entry.js': "import './shared.js';",
    'public/shared.js': 'export const value=1;',
    'public/deep.html': '<script type="module" src="/deep.js"></script>',
    'public/deep.js': "function renderView(){document.body.replaceChildren('deep')} renderView();",
    'public/setup.html': '<script type="module" src="/setup.js"></script>',
    'public/setup.js': "function renderForm(){document.body.replaceChildren('setup')} renderForm();",
  }, (report) => {
    assert.equal(report.pages.find((page) => page.file === 'public/deep.html').navigationReferencedFromHome, false);
    assert.deepEqual(report.disconnectedModules, []);
    assert.deepEqual(report.inactiveInClerkModeModules, ['public/setup.js']);
  });
});
test('computed imports and navigation are reported as unresolved rather than assumed connected', async () => {
  await fixture({
    'public/staff-auth.html': entry,
    'public/entry.js': "import('/missing.js'); import(moduleName); window.location.assign(serverDestination);",
  }, (report) => {
    assert.equal(report.missingLocalScripts[0].specifier, '/missing.js');
    assert.equal(report.computedReferences.length, 2);
  });
});
test('valid project-local imports outside the UI graph are not reported as missing', async () => {
  await fixture({
    'public/staff-auth.html': entry,
    'public/entry.js': "import {fields} from '../src/resident/benefitInterviewFields.js'; console.log(fields);",
    'src/resident/benefitInterviewFields.js': 'export const fields=[];',
  }, (report) => assert.deepEqual(report.missingLocalScripts, []));
});
