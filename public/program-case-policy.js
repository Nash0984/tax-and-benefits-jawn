import { h } from './shared.js';

export function policyBindingPanel(view, applicant, actions, status) {
  const binding = view.policyBinding || {};
  const snapshot = binding.snapshot;
  const available = binding.available;
  const hasCurrentBinding = Boolean(snapshot && binding.current);
  const usesSourcePackage = !snapshot && !available && !binding.verifiedReferences;
  const label = (policy) => policy ? `${policy.label || 'Policy version'} · ${policy.effectiveFrom || 'date unavailable'} through ${policy.effectiveTo || 'no end date'}` : 'No active dated policy is available for this case.';
  return h('section', { class: 'pc-panel pc-policy-binding' },
    h('h3', {}, 'Dated policy basis'),
    h('p', { class: 'pc-muted' }, snapshot
      ? `${snapshot.label || 'Policy version'} · effective ${snapshot.effectiveFrom || 'date unavailable'} through ${snapshot.effectiveTo || 'no end date'}`
      : 'No policy version is currently bound to this case.'),
    snapshot ? h('p', { class: 'pc-source' }, `Policy version ${snapshot.id || 'not supplied'} · Source ${snapshot.citation || 'citation not supplied'} · Content hash ${snapshot.contentHash || 'not supplied'}`) : null,
    snapshot?.references?.length ? h('ul', { class: 'pc-list' }, snapshot.references.map((reference) =>
      h('li', {}, `${reference.authority.authority} (${reference.jurisdiction}): `,
        reference.authority.url.startsWith('https://') ? h('a', { href: reference.authority.url }, reference.authority.citation)
          : reference.authority.citation,
        ` · ${reference.from} through ${reference.through}`))) : null,
    h('p', { class: hasCurrentBinding || usesSourcePackage ? 'message message-success' : 'message message-warning' },
      binding.referenceMessage ? binding.referenceMessage :
      usesSourcePackage ? 'This case uses its pinned source package and staff-verified policy inputs. A dated parameter version can be staged and tested in policy controls.' :
      hasCurrentBinding ? 'This case is bound to the currently applicable dated policy.' :
        `Policy basis needs staff review. Available for this case date: ${label(available)} ${snapshot ? 'The recorded binding is stale; facts, attestation, and prior decision must be reviewed after binding.' : 'Bind the available active version before evaluation or a staff decision.'}`),
    !applicant && available && available.id !== snapshot?.id
      ? h('button', { class: 'button button-secondary', type: 'button',
        onclick: (event) => actions.bindPolicy({ version: view.version, policyId: available.id }, event.currentTarget) },
      `Bind available version · ${available.label || available.id}`)
      : null,
    !applicant && available && available.id === snapshot?.id && !binding.current
      ? h('button', { class: 'button button-secondary', type: 'button',
        onclick: (event) => actions.bindPolicy({ version: view.version, policyId: available.id }, event.currentTarget) },
      'Rebind current version and reset review')
      : null,
    h('p', { class: 'pc-muted' }, 'Binding merges only the declared policy parameters and resets facts review, attestation, and decision for explicit human review. Prior case history is retained.'),
    status);
}
