import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continuedBenefitsAnswer, continuedBenefitsQuestion } from '../src/programs/continuedBenefits.js';
import { noticeChecklist } from '../src/programs/noticeChecklist.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';

const programCodes = [...new Set(loadPortfolioCatalog().list().map((item) => item.programCode))];
const ids = (code, kind, options) => noticeChecklist(code, kind, options).parts.map(({ id }) => id);

test('the continued benefits question names the program and never says benefits will continue', () => {
  for (const [code, question] of [
    ['SNAP', 'Do you want your SNAP benefits to continue during the review?'],
    ['oh_medicaid', 'Do you want your Medicaid to continue during the review?'],
    ['PA_CHIP', 'Do you want your CHIP coverage to continue during the review?'],
    ['WIC', 'Do you want your WIC benefits to continue during the review?'],
    ['nj_tanf', 'Do you want your cash assistance to continue during the review?'],
    ['ccdf_oh', 'Do you want your child care assistance to continue during the review?'],
    ['LIFELINE', 'Do you want your benefits to continue during the review?'],
  ]) assert.equal(continuedBenefitsQuestion(code, 'denial').question, question);

  for (const code of programCodes) {
    for (const kind of ['approval', 'denial']) {
      const asked = continuedBenefitsQuestion(code, kind);
      if (!asked) continue;
      assert.deepEqual(asked.answers.map(({ value }) => value), ['yes', 'no']);
      assert.match(asked.help, /^The agency must decide if (it|they) can continue/);
      assert.equal(/\bwill continue\b/.test(JSON.stringify(asked)), false, code);
    }
  }
  assert.match(continuedBenefitsQuestion('SNAP', 'approval').question, /^If this decision changed your SNAP benefits,/);
});

test('programs that pay once or through a tax return are not asked', () => {
  for (const code of ['LIHEAP', 'tax_eitc', 'AOTC', 'SEBT', 'PHL_HOMESTEAD', 'CHI_EMERGENCY_AID']) {
    assert.equal(continuedBenefitsQuestion(code, 'denial'), null, code);
  }
});

test('no answer counts as yes for SNAP and for no other program', () => {
  for (const code of programCodes.filter((item) => continuedBenefitsQuestion(item, 'denial'))) {
    assert.equal(continuedBenefitsAnswer(code, 'denial').countsAsYes, /(^|_)snap$/i.test(code), code);
    assert.equal(continuedBenefitsAnswer(code, 'denial', 'yes').countsAsYes, true);
    assert.equal(continuedBenefitsAnswer(code, 'denial', 'no').countsAsYes, false);
  }
  assert.equal(continuedBenefitsAnswer('SNAP', 'denial').citation, '7 CFR 273.15(k)(1)');
});

test('every program has a notice checklist for each kind of notice', () => {
  for (const code of programCodes) {
    for (const kind of ['approval', 'denial']) {
      const { source, parts } = noticeChecklist(code, kind);
      assert.ok(parts.length >= 4, `${code} ${kind}`);
      assert.equal(new Set(parts.map(({ id }) => id)).size, parts.length, `${code} ${kind}`);
      assert.ok(parts.some(({ id }) => id === 'hearing'), `${code} ${kind}`);
      if (source === 'federal_rule') assert.ok(parts.some(({ citation }) => citation), `${code} ${kind}`);
    }
  }
});

test('the parts follow the rule for each program and kind of notice', () => {
  assert.deepEqual(ids('oh_snap', 'denial'),
    ['reasons', 'hearing', 'contact', 'legal-help', 'other-benefits', 'unfinished-application']);
  assert.deepEqual(ids('oh_snap', 'approval'),
    ['amount', 'dates', 'first-payment', 'proof-still-due', 'hearing', 'contact', 'legal-help']);
  assert.deepEqual(ids('nyc_snap', 'denial'), ids('SNAP', 'denial'));
  assert.ok(ids('nm_medicaid', 'denial').includes('continued-benefits'), '42 CFR 431.210(e)');
  assert.ok(ids('PA_CHIP', 'denial').includes('continued-benefits'), '42 CFR 457.1180');
  assert.equal(noticeChecklist('nj_tanf', 'denial').source, 'general');
  assert.equal(noticeChecklist('nj_tanf', 'denial').parts.find(({ id }) => id === 'hearing').citation, '42 U.S.C. 602(a)(1)(B)(iii)');
});

test('a denial with no appeal date adds one more part, and an approval does not', () => {
  assert.equal(ids('SNAP', 'denial', { appealDateRecorded: false }).at(-1), 'no-appeal-date');
  assert.equal(ids('SNAP', 'denial', { appealDateRecorded: true }).includes('no-appeal-date'), false);
  assert.equal(ids('SNAP', 'approval', { appealDateRecorded: false }).includes('no-appeal-date'), false);
});
