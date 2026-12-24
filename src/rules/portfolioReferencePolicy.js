import { AppError } from '../errors.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { deriveReferenceInputs, referenceApplicability } from './portfolioReferenceWorkflows.js';
import { programReferenceSelector, validPolicyDate } from './programReferencePolicy.js';

const errors = {
  outside_period: 'No verified reference covers the exact program, jurisdiction, and date. Save the case for review; do not substitute another threshold.',
  missing_reference: 'A required reference for this exact program and jurisdiction has not been released.',
  ambiguous: 'More than one verified reference covers this program, jurisdiction, and date. Staff cannot use them until the conflict is resolved.',
  unresolved: 'This reference does not have valid source-review evidence. A policy reviewer must review and publish it before a new rule check.',
  review_due: 'The reference’s recorded review deadline has passed. A policy reviewer must review and publish it before a new rule check.',
  withdrawn: 'This reference was withdrawn for the requested date. Do not substitute another threshold.',
  invalid_reference: 'The dated reference could not be verified. No rule check was made.',
  invalid_date: 'Enter the effective date for this check, or a date within the applicable tax year.',
  jurisdiction_not_supported: 'This workflow has no verified reference for the selected agency jurisdiction.',
  reference_store_unavailable: 'The dated program reference store is unavailable.',
  unsupported_household_size: 'The published table used here does not supply this household size. Check the administering program’s instructions.',
  missing_facts: 'Complete the household size or filing status needed to select the published value.',
  binding_required: 'Bind the applicable verified reference version before running this rule check.',
};
const coverageStatuses = new Set([
  'missing_reference', 'outside_period', 'ambiguous', 'unresolved', 'review_due', 'withdrawn',
]);
export function requireReferenceInputs(result) {
  if (result && result.status !== 'available') {
    throw new AppError(409, `program_reference_${result.status}`, errors[result.status]);
  }
  return result?.facts;
}

export function createPortfolioReferencePolicy({ agencyStateCode, referenceStore }) {
  const snapshotContent = (pkg, references) => ({
    packageId: pkg.id, packageHash: pkg.hash, program: pkg.referenceWorkflow.program,
    jurisdiction: pkg.referenceWorkflow.jurisdiction, agencyStateCode, references,
  });

  function resolve(pkg, date) {
    const workflow = pkg.referenceWorkflow;
    const selectors = referenceApplicability(workflow, agencyStateCode);
    if (!selectors) return { status: 'jurisdiction_not_supported' };
    if (!referenceStore) return { status: 'reference_store_unavailable' };
    const references = [];
    for (const selector of selectors) {
      const selected = referenceStore.resolve(workflow.program, selector, date);
      if (selected.status !== 'available') return { status: selected.status };
      references.push(selected.reference);
    }
    const content = snapshotContent(pkg, references);
    const contentHash = evidenceHash(content);
    return { status: 'available', snapshot: { ...content, contentHash, id: `references-${contentHash}`,
      label: workflow.title, effectiveFrom: references.map((item) => item.from).sort().at(-1),
      effectiveTo: references.map((item) => item.through).sort()[0],
      citation: references.map(({ authority }) => authority.citation).join('; '), parameters: {},
    } };
  }

  function coverageIssues(pkg, date, retained) {
    const workflow = pkg.referenceWorkflow;
    const selectors = referenceApplicability(workflow, agencyStateCode);
    if (!selectors || !referenceStore || !validPolicyDate(date) || !Array.isArray(retained.references)
      || evidenceHash(snapshotContent(pkg, retained.references)) !== retained.contentHash) return [];

    return selectors.flatMap((selector) => {
      const scope = programReferenceSelector(workflow.program, selector);
      const coveredBefore = retained.references.some((row) => row.from <= date && date <= row.through
        && programReferenceSelector(row.program, row).every((value, i) => value === scope[i]));
      if (!coveredBefore) return [];
      const { status } = referenceStore.resolve(workflow.program, selector, date);
      return coverageStatuses.has(status) ? [{ status, program: workflow.program, ...selector, policyDate: date }] : [];
    });
  }

  const parameters = (pkg, basis, facts) => deriveReferenceInputs(pkg.referenceWorkflow, basis.references, facts);

  function input(pkg, basis, facts) {
    const derived = parameters(pkg, basis, facts);
    if (derived.status !== 'available') return { status: derived.status, basis };
    const solverFacts = Object.fromEntries(pkg.solverFactNames.filter((key) => Object.hasOwn(facts, key)).map((key) => [key, facts[key]]));
    return { status: 'available', basis, facts: { ...solverFacts, ...derived.facts } };
  }

  return { resolve, coverageIssues, input, parameters, message: (status) => errors[status] ?? null };
}
