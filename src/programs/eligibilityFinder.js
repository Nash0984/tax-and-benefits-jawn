import { evaluateCondition } from '../../public/interview-conditions.js';
import { STATE_CODES } from '../eligibility/agencyProfile.js';
import { AppError } from '../errors.js';
import { listAgencyPacks, loadAgencyPack } from '../interviews/agencyPackLoader.js';
import { grossMonthlyIncomeLimitForSize, lastSupportedDay } from '../rules/jurisdictionIncomeRules.js';
import { getProgramCatalog } from './programCatalog.js';

const STATE_NAMES = Object.freeze({
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida',
  GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana',
  IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine',
  MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin',
  WY: 'Wyoming',
});

const EMPLOYMENT_VALUES = new Set(['Employed', 'Self-employed', 'Not employed', 'Retired', 'Other']);
const HOUSING_VALUES = new Set(['Rent', 'Own', 'Live with others', 'No fixed address', 'Other']);

function snapshotForState(jurisdictionIncomeSources, stateCode, today) {
  const snapshots = Array.isArray(jurisdictionIncomeSources?.snapshots)
    ? jurisdictionIncomeSources.snapshots.filter((item) => String(item.stateCode || '').toUpperCase() === stateCode)
    : [];
  if (!snapshots.length) return null;
  return snapshots.find((item) => item.effectiveFrom <= today && today <= lastSupportedDay(item, jurisdictionIncomeSources)) ?? null;
}

export function getFinderOptions({ jurisdictionIncomeSources = null, packsDir } = {}) {
  const catalog = getProgramCatalog();
  const packsByCode = new Map(
    listAgencyPacks(packsDir).map((pack) => [String(pack.jurisdictionCode || '').toUpperCase(), pack]),
  );
  const statesWithSnapTable = new Set(
    (jurisdictionIncomeSources?.snapshots || []).map((item) => String(item.stateCode || '').toUpperCase()),
  );

  const states = [...STATE_CODES].map((code) => {
    const pack = packsByCode.get(code) || null;
    const listings = catalog.programs.filter((program) =>
      String(program.stateCode || program.jurisdictionCode || '').toUpperCase() === code);
    const workflowFamilies = catalog.families.filter((family) =>
      family.sourceWorkflows.some((workflow) => String(workflow.jurisdictionCode || '').toUpperCase() === code));
    return {
      code,
      name: STATE_NAMES[code] || code,
      hasSnapIncomeTable: statesWithSnapTable.has(code),
      hasAdaptiveInterview: Boolean(pack),
      interviewRoute: pack ? `/interviews/${encodeURIComponent(code.toLowerCase())}` : null,
      listingCount: listings.length,
      workflowCount: workflowFamilies.length,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  return {
    states,
    reviewedOn: jurisdictionIncomeSources?.reviewedOn || catalog.reviewedOn || null,
  };
}

export function screenEligibility(input, { jurisdictionIncomeSources = null, packsDir, clock = () => new Date() } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(400, 'invalid_finder_input', 'Provide your state, household size, and monthly income.');
  }
  const stateCode = typeof input.stateCode === 'string' ? input.stateCode.trim().toUpperCase() : '';
  if (!STATE_CODES.has(stateCode)) {
    throw new AppError(400, 'invalid_finder_input', 'Choose a valid U.S. state or District of Columbia.');
  }
  const householdSize = Number(input.householdSize);
  if (!Number.isSafeInteger(householdSize) || householdSize < 1 || householdSize > 20) {
    throw new AppError(400, 'invalid_finder_input', 'Household size must be a whole number from 1 to 20.');
  }
  const grossMonthlyIncome = Number(input.grossMonthlyIncome);
  if (!Number.isFinite(grossMonthlyIncome) || grossMonthlyIncome < 0 || grossMonthlyIncome > 1_000_000) {
    throw new AppError(400, 'invalid_finder_input', 'Monthly income must be $0 or more.');
  }
  const hasChildUnderFive = input.hasChildUnderFive === true;
  const hasOlderAdultOrDisability = input.hasOlderAdultOrDisability === true;
  const employmentStatus = EMPLOYMENT_VALUES.has(input.employmentStatus) ? input.employmentStatus : 'Employed';
  const housingType = HOUSING_VALUES.has(input.housingType) ? input.housingType : 'Rent';

  const snapshot = snapshotForState(jurisdictionIncomeSources, stateCode, clock().toISOString().slice(0, 10));
  const incomeLimit = snapshot ? grossMonthlyIncomeLimitForSize(snapshot, householdSize) : null;
  const snapScreen = snapshot && incomeLimit !== null
    ? {
      available: true,
      snapshotId: snapshot.id,
      householdSize,
      grossMonthlyIncome,
      incomeLimit,
      withinLimit: grossMonthlyIncome <= incomeLimit,
      effectiveFrom: snapshot.tableEffectiveFrom ?? snapshot.effectiveFrom,
      effectiveTo: snapshot.effectiveTo,
      reviewedOn: snapshot.reviewedOn ?? jurisdictionIncomeSources?.reviewedOn ?? null,
      notes: snapshot.notes,
      sources: snapshot.sources || [],
    }
    : {
      available: false,
      reason: `No dated ${STATE_NAMES[stateCode] || stateCode} SNAP gross-income table is loaded for today. Use the official state program link or browse available rule packages below.`,
    };

  const pack = loadAgencyPack(stateCode, packsDir);
  const answers = {
    householdSize,
    grossMonthlyIncome,
    children: hasChildUnderFive ? 1 : 0,
    hasChildUnderFive: hasChildUnderFive ? 'Yes' : 'No',
    hasOlderAdultOrDisability: hasOlderAdultOrDisability ? 'Yes' : 'No',
    applicantAge: hasOlderAdultOrDisability ? 65 : 35,
    employmentStatus,
    housingType,
  };
  let adaptiveInterview = { available: false };
  if (pack) {
    const recommendedPrograms = (pack.recommendations || [])
      .filter((rec) => evaluateCondition(rec.when, answers))
      .map((rec) => {
        const meta = pack.programs?.[rec.programCode] || {};
        return {
          programCode: rec.programCode,
          name: meta.name || rec.programCode.toUpperCase(),
          category: meta.category || null,
          reason: rec.reason,
        };
      });
    adaptiveInterview = {
      available: true,
      jurisdictionCode: stateCode,
      jurisdictionName: pack.jurisdictionName || STATE_NAMES[stateCode] || stateCode,
      title: pack.unifiedTitle || `${STATE_NAMES[stateCode] || stateCode} Benefits & Tax Interview`,
      interviewRoute: `/interviews/${encodeURIComponent(stateCode.toLowerCase())}`,
      recommendedPrograms,
    };
  }

  const catalog = getProgramCatalog();
  const matchedListings = catalog.programs
    .filter((program) => String(program.stateCode || program.jurisdictionCode || '').toUpperCase() === stateCode
      && program.workflowStatus !== 'source-review' && program.actionUrl)
    .map((program) => ({
      id: program.id,
      name: program.name,
      shortName: program.shortName,
      category: program.category,
      authority: program.authority,
      jurisdiction: program.jurisdiction,
      summary: program.summary,
      actionLabel: program.actionLabel,
      actionUrl: program.actionUrl,
      sourceUrl: program.sourceUrl,
      sourceLabel: program.sourceLabel,
    }));

  const coveredProgramFamilies = catalog.families
    .filter((family) => family.sourceWorkflows.some((workflow) =>
      String(workflow.jurisdictionCode || '').toUpperCase() === stateCode))
    .map((family) => ({
      id: family.id,
      name: family.name,
      category: family.category,
      summary: family.summary,
    }));

  return {
    stateCode,
    stateName: STATE_NAMES[stateCode] || stateCode,
    householdSize,
    grossMonthlyIncome,
    snapScreen,
    adaptiveInterview,
    matchedListings,
    coveredProgramFamilies,
    directoryUrl: `/programs/?jurisdiction=${encodeURIComponent(stateCode)}`,
    disclaimer: 'This screen checks published income tables and program criteria to help you find next steps. Only the administering agency can make an official eligibility decision.',
  };
}
