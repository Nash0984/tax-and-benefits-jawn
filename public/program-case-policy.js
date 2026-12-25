import { h } from './shared.js';
import { coverageGapReportUrl } from './program-reference-suggestions.js';

const valueLabels = {
  referenceIncomeLimitCents: 'Income limit for this case',
  referenceApprovalRequired: 'Verification value required by the rule',
  referenceMinimumWithheldCents: 'Withholding threshold',
};
const referenceTypes = {
  'income-authority': 'Income rule authority',
  'household-limits': 'Household income limit table',
  'program-participation': 'Qualifying program participation rule',
  'phaseout-start': 'Tax credit phaseout threshold',
  'state-approval': 'State tax forgiveness approval requirement',
  'city-petition': 'City wage tax refund petition requirement',
};
const coverageReasons = {
  missing_reference: 'No reviewed version is released for this reference scope.',
  outside_period: 'No reviewed version covers the saved case date.',
  ambiguous: 'More than one reviewed version covers the saved case date.',
};
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const integer = new Intl.NumberFormat('en-US');
const valueText = (name, value) => {
  if (value == null) return 'Not available';
  if (typeof value === 'number') return name.endsWith('Cents') ? currency.format(value / 100) : integer.format(value);
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return value;
};
const dateRange = (from, through) => `${from || 'Start date not supplied'} through ${through || 'no recorded end date'}`;

function citationLink(citation, url) {
  if (url) {
    try {
      const source = new URL(url);
      if (source.protocol === 'https:' && !source.username && !source.password) {
        return h('a', { href: source.href }, citation);
      }
    } catch { /* Display the citation as text when it isn't a valid link. */ }
  }
  return citation;
}

function policyBasis(title, policy, emptyMessage) {
  return h('div', { class: 'pc-policy-basis' },
    h('h4', {}, title),
    policy ? [
      h('p', {}, policy.label || 'Dated policy version'),
      h('p', {}, `Covered dates: ${dateRange(policy.effectiveFrom, policy.effectiveTo)}`),
      policy.references?.length ? [
        h('p', {}, h('strong', {}, 'Primary sources')),
        h('ul', { class: 'pc-list' }, policy.references.map(({ authority, jurisdiction, from, through, reviewEvidence }) =>
          h('li', {}, `${authority.authority} (${jurisdiction}): `,
            citationLink(authority.citation, authority.url),
            ` · ${dateRange(from, through)}${reviewEvidence ? '' : ' · not yet reviewed'}`))),
      ] : h('p', {}, h('strong', {}, 'Recorded source citation: '),
        citationLink(policy.citation || 'Not supplied', policy.citation)),
      h('details', {},
        h('summary', {}, 'Version identifiers'),
        h('p', { class: 'pc-source' }, `Policy version ${policy.id} · Content hash ${policy.contentHash}`)),
    ] : h('p', {}, emptyMessage));
}

function policyValues(comparison, snapshot) {
  const beforeLabel = snapshot ? 'Bound version' : 'Before binding';
  const changes = comparison.values.filter(({ status }) => status !== 'unchanged');
  const changed = changes.some(({ status }) => status === 'changed');
  const incomplete = comparison.beforeMessage || comparison.afterMessage
    || changes.some(({ status }) => status === 'not_comparable');
  return h('div', {},
    h('h4', {}, 'Rule values for this case'),
    comparison.beforeMessage ? h('p', {}, `${beforeLabel}: ${comparison.beforeMessage}`) : null,
    comparison.afterMessage ? h('p', {}, `Applicable version: ${comparison.afterMessage}`) : null,
    !snapshot && comparison.values.some(({ before }) => before != null)
      ? h('p', {}, 'Before-binding values come from saved case inputs, not a dated policy version.') : null,
    changes.length ? h('ul', { class: 'pc-list' }, changes.map(({ name, before, after, status }) =>
      h('li', {},
        h('strong', {}, `${valueLabels[name] ?? name.replace(/([a-z])([A-Z])/g, '$1 $2')}: `),
        status === 'changed' ? 'Changed' : 'No comparable value',
        h('dl', { class: 'pc-evidence' },
          h('dt', {}, beforeLabel), h('dd', {}, valueText(name, before)),
          h('dt', {}, 'Applicable version'), h('dd', {}, valueText(name, after)))))) : null,
    !changed && !incomplete ? h('p', {}, 'No rule values differ for this case’s saved facts.') : null,
    incomplete ? h('p', { class: 'pc-muted' }, 'A missing value is not a change. Use the saved facts and the cited sources to review it.') : null,
    h('p', { class: 'pc-muted' }, 'This comparison uses saved facts. It does not run the checks or make a decision.'));
}

function referenceEscalation(issue, canPublish) {
  if (!issue) return 'Ask your agency’s policy reviewers to verify the scope before requesting a correction.';
  if (issue.status === 'missing_reference') {
    return [h('a', { href: coverageGapReportUrl(issue) }, 'Report this coverage gap to your agency'),
      '. The report contains only the reference scope and policy date.'];
  }
  if (!canPublish) return 'Contact your agency’s policy reviewers with the reference scope above.';
  if (issue.layer === 'federal' || issue.layer === 'federal-area') {
    return 'Escalate this shared reference to platform policy reviewers through your agency’s policy process.';
  }
  return [h('a', { href: '/program-policy.html#reference-publication' }, 'Open agency reference publishing'),
    ' to review this exact scope.'];
}

function referenceCoverageDetails({ issues, canPublishAgencyReferences }) {
  return h('div', {},
    h('h4', {}, 'Required reference coverage'),
    issues.length ? h('ul', { class: 'pc-list' }, issues.map((issue) => h('li', {},
      h('strong', {}, referenceTypes[issue.key] ?? issue.key),
      h('p', {}, coverageReasons[issue.status]),
      h('dl', { class: 'pc-evidence' },
        h('dt', {}, 'Program'), h('dd', {}, issue.program),
        h('dt', {}, 'Reference jurisdiction'), h('dd', {}, issue.jurisdiction),
        h('dt', {}, 'Exact scope'), h('dd', {}, `${issue.key} · ${issue.layer} · ${issue.basis}`),
        h('dt', {}, 'Saved case date'), h('dd', {}, issue.policyDate)),
      h('p', {}, h('strong', {}, 'Escalation: '), referenceEscalation(issue, canPublishAgencyReferences))))) : [
      h('p', {}, 'The affected reference scope could not be verified for this case.'),
      h('p', {}, h('strong', {}, 'Escalation: '), referenceEscalation(null, canPublishAgencyReferences)),
    ],
    h('p', { class: 'pc-muted' }, 'The bound version stays on the case for history. Do not substitute another table or date. Share only policy details when escalating.'));
}

export function policyBindingPanel(view, applicant, actions, status) {
  const { snapshot, available, current, verifiedReferences, referenceMessage } = view.policyBinding || {};
  const comparison = !applicant && view.policyComparison;
  const canBind = comparison?.status === 'available';
  const usesSourcePackage = !snapshot && !available && !verifiedReferences && !comparison;
  const heading = comparison ? 'Compare dated policies' : 'Dated policy basis';

  return h('section', { class: 'pc-panel pc-policy-binding' },
    h('h3', {}, heading),
    comparison ? h('p', {}, `Case policy date: ${view.policyDate}`) : null,
    h('p', { class: current || usesSourcePackage ? 'message message-success' : 'message message-warning' },
      canBind ? 'An applicable version is available but is not bound to this case. Review both versions before binding.'
        : comparison?.message || referenceMessage
          || (usesSourcePackage ? 'This case uses its source package and staff-verified inputs.'
            : current ? 'This case is bound to the currently applicable dated policy.' : 'The dated policy basis needs staff review.')),
    h('div', { class: 'pc-policy-bases' },
      policyBasis('Bound version', snapshot, 'No dated version is bound to this case.'),
      comparison ? policyBasis('Applicable version', canBind ? available : null, 'No applicable replacement is available to bind.') : null),
    comparison?.referenceCoverage ? referenceCoverageDetails(comparison.referenceCoverage) : null,
    canBind ? [
      policyValues(comparison, snapshot),
      h('p', {}, 'Binding keeps your saved case facts except for values supplied by the new policy. It resets the current review, attestation, and decision. Prior decisions, checks, and filings stay in the case history.'),
      h('button', { class: 'button button-secondary', type: 'button',
        onclick: (event) => actions.bindPolicy({ version: view.version, policyId: available.id }, event.currentTarget) },
      'Bind applicable version and reopen review'),
    ] : null,
    status);
}
