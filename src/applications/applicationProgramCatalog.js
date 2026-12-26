import { readFileSync } from 'node:fs';
import { sameCode } from '../identifiers/codeIdentity.js';
import { familyForSourceProgram, listProgramFamilies } from '../programs/programFamilies.js';
import { packageDateIssue } from '../rules/packagePeriod.js';

const sourceConfiguration = JSON.parse(readFileSync(
  new URL('../../config/benefit-application-sources.json', import.meta.url), 'utf8',
));
if (sourceConfiguration.schemaVersion !== 1 || !Array.isArray(sourceConfiguration.bindings)
  || sourceConfiguration.bindings.some((binding) => !binding
    || ['jurisdictionCode', 'familyId', 'name', 'packageId']
      .some((key) => typeof binding[key] !== 'string' || !binding[key].trim()))) {
  throw new TypeError('The benefit application source configuration is invalid.');
}
const familyNames = new Map(listProgramFamilies().map(({ id, name }) => [id, name]));

// These source selections were previously embedded in the resident service.
// They select material for staff review, not authority approval or full legal coverage.
export function applicationProgramCatalog({
  stateCode, catalog, policyDate, snapInterviewPolicy, bindings = sourceConfiguration.bindings,
}) {
  const groups = new Map();
  for (const source of catalog.list()) {
    if (!source.current || !sameCode(source.jurisdictionCode, stateCode)) continue;
    const familyId = familyForSourceProgram(source.programCode) ?? source.programCode;
    const key = familyId.toUpperCase();
    if (!groups.has(key)) groups.set(key, { familyId, sources: [] });
    groups.get(key).sources.push(source);
  }
  const availablePrograms = [];
  const unavailablePrograms = [];
  if (snapInterviewPolicy && !groups.has('SNAP')) groups.set('SNAP', { familyId: 'SNAP', sources: [] });
  for (const { familyId, sources: every } of groups.values()) {
    // A program whose limit changes has a package for each period. Offer the one in force on the filing date.
    const inForce = every.filter((source) => !packageDateIssue(source, policyDate));
    const sources = inForce.length ? inForce : every;
    const name = familyNames.get(familyId) ?? sources[0]?.programCode ?? familyId;
    if (familyId === 'SNAP' && snapInterviewPolicy) {
      const option = snapInterviewPolicy.forDate(policyDate);
      if (option) availablePrograms.push({
        ...option, familyId, jurisdictionCode: stateCode, policyStatus: 'staff-review-required',
      });
      else unavailablePrograms.push({
        name, programCode: familyId, jurisdictionCode: stateCode,
        reason: 'The dated SNAP filing references are unavailable. Existing drafts and case history are retained.',
      });
      continue;
    }
    const configured = bindings.filter((binding) =>
      sameCode(binding.jurisdictionCode, stateCode) && sameCode(binding.familyId, familyId));
    const selected = configured.length === 1
      ? sources.find((source) => source.id === configured[0].packageId)
      : configured.length === 0 && sources.length === 1 ? sources[0] : null;
    const issue = configured.length > 1 ? 'Multiple application source bindings need reconciliation.'
      : !selected ? 'The program has multiple source candidates or a missing binding; agency policy configuration must select its filing source.'
      : selected.scopeIssue ?? selected.executionIssue
        ?? (packageDateIssue(selected, policyDate) ? 'The selected source is not effective on the filing date.' : null);
    if (issue) {
      unavailablePrograms.push({
        name, programCode: familyId, jurisdictionCode: stateCode, reason: issue,
      });
      continue;
    }
    availablePrograms.push({
      code: familyId, familyId, name: configured[0]?.name ?? name,
      packageId: selected.id, programCode: selected.programCode,
      jurisdictionCode: selected.jurisdictionCode, policyStatus: 'staff-review-required',
      sourceSummary: 'Source-linked application for staff review; not an eligibility decision or authority submission.',
    });
  }
  const order = listProgramFamilies().map(({ id }) => id);
  availablePrograms.sort((a, b) => {
    const ai = order.indexOf(a.familyId);
    const bi = order.indexOf(b.familyId);
    return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi) || a.name.localeCompare(b.name);
  });
  return { availablePrograms, unavailablePrograms };
}
