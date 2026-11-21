import { h } from './shared.js';

export const correctionStates = {
  ready: 'Ready to assign',
  assigned: 'Waiting for worker acknowledgment',
  accepted: 'Waiting for issuance evidence',
  evidence_submitted: 'Waiting for supervisor verification',
  returned: 'Returned to the worker',
  confirmed: 'Issuance evidence verified by supervisor',
};
export const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
export const correctionUrl = (id) => `/eligibility-qc-corrections.html?correction=${encodeURIComponent(id)}`;

export function issuanceSummary(item) {
  if (item.status === 'confirmed') {
    return h('div', {}, h('p', {}, 'Payment confirmed by the eligibility supervisor based on the referenced issuance record. This workflow did not issue benefits.'),
      h('p', {}, `Record ${item.evidence.reference}: ${money(item.evidence.originalIssuedCents)} original and ${money(item.evidence.supplementalIssuedCents)} supplemental issuance.`),
      h('p', {}, `Confirmed by ${item.supervisor} on ${new Date(item.evidence.confirmedAt).toLocaleString()}.`));
  }
  return h('p', {}, 'Payment not verified.', item.status === 'evidence_submitted' ? ' Staff submitted evidence; supervisor verification is pending.' : '');
}

export function programCaseQcEvidence(items) {
  if (!items?.length) return null;
  return h('section', { class: 'pc-panel' }, h('h3', {}, 'SNAP QC correction evidence'),
    items.map((item) => h('article', { class: 'pc-rule' },
      h('h4', {}, `QC review ${item.finding.reviewNo} · ${item.finding.sampleMonth}`),
      h('p', {}, `${correctionStates[item.status]} · Frozen round ${item.finding.round}`),
      issuanceSummary(item),
      h('a', { href: correctionUrl(item.id) }, `Open follow-up for QC review ${item.finding.reviewNo}`))));
}
