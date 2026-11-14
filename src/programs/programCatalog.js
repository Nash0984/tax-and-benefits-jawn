import { listProgramDirectory, PROGRAM_DIRECTORY_METADATA } from './programDirectory.js';
import { listProgramFamilies } from './programFamilies.js';

// Single public catalog contract shared by the app and synthetic datasets.
// Never expose private portfolio paths/Drive identifiers as public program data.
export function getProgramCatalog() {
  const programs = listProgramDirectory();
  const families = listProgramFamilies().map((family) => {
    const instances = programs.filter((program) => program.familyId === family.id);
    return {
      ...family,
      instanceIds: instances.map((program) => program.id),
      instanceCount: instances.length,
      jurisdictions: [...new Set(instances.map((program) => program.jurisdiction))],
      status: instances.length ? 'listings-available' : 'jurisdiction-configuration-needed',
      coverageNote: instances.length
        ? 'Inspect each listing for its jurisdiction, authority, source review and available next step. A listing does not establish a live integration.'
        : 'Program family included in the broader catalog. A jurisdiction-specific authority, reviewed source and pathway must be configured before an application action is offered.',
    };
  });
  return {
    ...PROGRAM_DIRECTORY_METADATA,
    catalogSchemaVersion: 1,
    coverage: {
      familyCount: families.length,
      authorityListingCount: programs.length,
      nationalExecutableCoverageVerified: false,
    },
    families,
    programs,
  };
}
