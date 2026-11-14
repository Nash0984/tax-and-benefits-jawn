import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { commercialReport } from '../scripts/reports/commercial-report.mjs';
import { escapeHtml, renderHtml, renderPdf } from '../scripts/reports/render-commercial-report.mjs';

test('commercial assessment preserves job, AI, portfolio, economics and release boundaries', () => {
  const ids = commercialReport.sections.map((section) => section.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['jobs', 'competition', 'intelligence', 'usability', 'differentiation', 'portfolio', 'commercial', 'economics', 'release']) {
    assert.ok(ids.includes(id));
  }
  const all = JSON.stringify(commercialReport);
  for (const claim of ['completeEligibilityDetermination=false', 'synthetic', 'TaxSlayer', 'Truv', 'Z3', 'jawnarch', 'qc_platform', 'JAWNmono1', '414 tests']) {
    assert.ok(all.includes(claim), `Missing assessment boundary: ${claim}`);
  }
  for (const section of commercialReport.sections) {
    for (const file of section.evidence || []) assert.ok(existsSync(file), `Missing source: ${file}`);
    for (const row of section.rows || []) assert.equal(row.length, 3);
  }
});

test('report HTML is self-contained, escaped, navigable and sized for delivery', () => {
  assert.equal(escapeHtml('<img onerror="x">&'), '&lt;img onerror=&quot;x&quot;&gt;&amp;');
  const html = renderHtml('synthetic-revision');
  assert.match(html, /synthetic-revision/);
  assert.match(html, /scope="row"/);
  assert.match(html, /aria-label="Report contents"/);
  assert.doesNotMatch(html, /<script|<iframe|<link[^>]*stylesheet|<img/);
  assert.ok(Buffer.byteLength(html) < 5_242_880);
  for (const section of commercialReport.sections) assert.ok(html.includes(`id="${section.id}"`));
});

test('report PDF generates a readable multi-page document', () => {
  const pdf = renderPdf('synthetic-revision');
  assert.ok(pdf.bytes.subarray(0, 5).equals(Buffer.from('%PDF-')));
  assert.ok(pdf.pages >= commercialReport.sections.length + 2);
  assert.ok(pdf.bytes.length > 10000);
});
