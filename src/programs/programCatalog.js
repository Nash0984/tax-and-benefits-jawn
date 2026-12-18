import { listApprovedSourceDomains, listProgramDirectory, PROGRAM_DIRECTORY_METADATA } from './programDirectory.js';
import { listProgramFamilies, familyForSourceProgram } from './programFamilies.js';
import { loadPortfolioCatalog } from '../rules/portfolioCatalog.js';

// Single public catalog contract shared by the app and synthetic datasets.
// Never expose private portfolio paths/Drive identifiers as public program data.
export function getProgramCatalog() {
  const programs = listProgramDirectory();
  const sourcePackages = loadPortfolioCatalog().list().filter((item) => item.current && !item.scopeIssue && !item.executionIssue);
  const families = listProgramFamilies().map((family) => {
    const instances = programs.filter((program) => program.familyId === family.id);
    const sourceWorkflows = sourcePackages.filter((item) => familyForSourceProgram(item.programCode) === family.id)
      .map((item) => ({ id: item.id, programCode: item.programCode, jurisdictionCode: item.jurisdictionCode,
        manualReviewRequired: item.manualRules.length > 0,
        effectiveFrom: item.rules.map((rule) => rule.effectiveDate).filter(Boolean).sort().at(-1) ?? null }));
    return {
      ...family,
      instanceIds: instances.map((program) => program.id),
      instanceCount: instances.length,
      sourceWorkflows,
      jurisdictions: [...new Set([...instances.map((program) => program.jurisdiction), ...sourceWorkflows.map((item) => item.jurisdictionCode.toUpperCase())])],
      status: instances.length ? 'listings-available' : sourceWorkflows.length ? 'source-workflows-available' : 'jurisdiction-configuration-needed',
      coverageNote: instances.length
        ? 'Inspect each listing for its jurisdiction, authority, source review and available next step. A listing does not establish a live integration.'
        : sourceWorkflows.length
          ? 'Source-linked workflows are configured for the listed jurisdictions. Check the exact source, effective period and connection status before proceeding.'
          : 'Program family included in the broader catalog. A jurisdiction-specific authority, reviewed source and pathway must be configured before an application action is offered.',
    };
  });
  return {
    ...PROGRAM_DIRECTORY_METADATA,
    catalogSchemaVersion: 1,
    approvedSourceDomains: listApprovedSourceDomains(),
    coverage: {
      familyCount: families.length,
      authorityListingCount: programs.length,
      nationalExecutableCoverageVerified: false,
    },
    families,
    programs,
  };
}
