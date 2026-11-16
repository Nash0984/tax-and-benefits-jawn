import { DOCUMENT_RETENTION_PROGRAMS, STATE_CODES } from '../eligibility/agencyProfile.js';
import { validateRuleSet } from '../calculation/snapRules.js';

const LEGACY_INCOME_POLICY_KEYS = ['id', 'program', 'effective', 'maximumMonthlyAmount', 'sources'];
const INCOME_POLICY_KEYS = [...LEGACY_INCOME_POLICY_KEYS, 'jurisdictionCode', 'documentRetention'];
const POLICY_KEYS = [
  'id', 'program', 'area', 'stateCodes', 'effective', 'sources', 'grossMonthlyIncomeLimit',
  'netMonthlyIncomeLimit', 'maximumAllotment', 'standardDeduction', 'minimumBenefit',
  'initialMonthMinimumAllotment', 'earnedIncomeDeductionPercent', 'householdSharePercent',
  'excessShelterHalfIncomePercent', 'excessMedicalThreshold', 'maximumExcessShelterDeduction',
  'processingDays', 'citations',
];
const TABLE_KEYS = ['bySize', 'eachAdditionalMember'];
const NUMERIC_KEYS = [
  'minimumBenefit', 'initialMonthMinimumAllotment', 'earnedIncomeDeductionPercent',
  'householdSharePercent', 'excessShelterHalfIncomePercent', 'excessMedicalThreshold',
  'maximumExcessShelterDeduction', 'processingDays',
];
const CITATION_KEYS = [
  'grossLimit', 'netLimit', 'eligibilityTests', 'earnedIncomeDeduction', 'standardDeduction',
  'medicalDeduction', 'dependentCareDeduction', 'excessShelterDeduction', 'rounding',
  'householdShare', 'minimumBenefit', 'initialMonthMinimum', 'noBenefitLargeHousehold',
  'processingStandard',
];
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const matchesKeys = (value, keys) => record(value)
  && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const integerIn = (value, min = 0, max = 1000000) => Number.isSafeInteger(value) && value >= min && value <= max;

function validPublicHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && !['localhost', 'localhost.localdomain'].includes(url.hostname)
      && !url.hostname.endsWith('.local') && !url.hostname.endsWith('.internal')
      && !/^(\d{1,3}\.){3}\d{1,3}$/.test(url.hostname)
      && !url.hostname.includes(':');
  } catch { return false; }
}

/** Strictly validates editable SNAP policy input. This checks structure, not whether law is interpreted correctly. */
export function validateEditableSnapPolicy(value, { area, stateCodes }) {
  const errors = [];
  if (!matchesKeys(value, POLICY_KEYS)) return ['Policy package must contain the supported SNAP fields only.'];
  if (!/^[a-z0-9][a-z0-9-]{1,126}[a-z0-9]$/.test(value.id)) errors.push('Use a new lowercase rule-set ID.');
  if (value.program !== 'SNAP') errors.push('Only SNAP policy packages are executable by this rules engine today.');
  if (typeof value.area !== 'string' || value.area.trim().length < 2 || value.area.length > 120 || value.area !== area) {
    errors.push('Policy area must match this agency’s configured SNAP rule family.');
  }
  if (!Array.isArray(value.stateCodes) || value.stateCodes.length === 0
    || value.stateCodes.length !== stateCodes.length
    || value.stateCodes.some((code) => typeof code !== 'string' || !STATE_CODES.has(code))
    || new Set(value.stateCodes).size !== value.stateCodes.length
    || [...value.stateCodes].sort().join(',') !== [...stateCodes].sort().join(',')) {
    errors.push('Jurisdictions must exactly match the agency’s configured SNAP rule family.');
  }
  if (!matchesKeys(value.effective, ['from', 'to']) || !isoDate(value.effective.from)
    || !isoDate(value.effective.to) || value.effective.from > value.effective.to) {
    errors.push('Effective dates must be real, ordered YYYY-MM-DD dates.');
  }
  if (!Array.isArray(value.sources) || value.sources.length === 0 || value.sources.length > 20
    || value.sources.some((source) => !matchesKeys(source, ['title', 'url'])
      || typeof source.title !== 'string' || source.title.trim().length < 3 || source.title.length > 200
      || !validPublicHttpsUrl(source.url))) {
    errors.push('Provide 1 to 20 titled HTTPS source links on public hosts. The app does not fetch or validate source content.');
  }
  for (const name of ['grossMonthlyIncomeLimit', 'netMonthlyIncomeLimit', 'maximumAllotment']) {
    const table = value[name];
    if (!matchesKeys(table, TABLE_KEYS) || !matchesKeys(table.bySize, ['1', '2', '3', '4', '5', '6', '7', '8'])
      || Object.values(table.bySize).some((number) => !integerIn(number))
      || !integerIn(table.eachAdditionalMember)) errors.push(`${name} must contain valid whole-dollar household-size values.`);
  }
  const deductions = value.standardDeduction;
  if (!matchesKeys(deductions, ['bySize', 'sixOrMoreMembers'])
    || !matchesKeys(deductions.bySize, ['1', '2', '3', '4', '5'])
    || Object.values(deductions.bySize).some((number) => !integerIn(number))
    || !integerIn(deductions.sixOrMoreMembers)) {
    errors.push('standardDeduction must contain valid whole-dollar values.');
  }
  for (const name of NUMERIC_KEYS) {
    const percent = ['earnedIncomeDeductionPercent', 'householdSharePercent', 'excessShelterHalfIncomePercent'].includes(name);
    if (!integerIn(value[name], name === 'processingDays' ? 1 : 0,
      percent ? 100 : name === 'processingDays' ? 365 : 1000000)) {
      errors.push(`${name} must be a supported whole number${percent ? ' from 0 to 100' : ''}.`);
    }
  }
  if (!matchesKeys(value.citations, CITATION_KEYS)
    || Object.values(value.citations).some((citation) => typeof citation !== 'string' || citation.trim().length < 3 || citation.length > 500)) {
    errors.push('Every supported SNAP calculation field needs a specific legal citation.');
  }
  if (errors.length > 0) return errors;
  return validateRuleSet(value);
}

/** Validates a SNAP income-evidence policy, independently of benefit calculations. */
export function validateEditableIncomePolicy(value, { jurisdictionCode = 'US' } = {}) {
  if (!matchesKeys(value, INCOME_POLICY_KEYS) && !matchesKeys(value, LEGACY_INCOME_POLICY_KEYS)) {
    return ['Income policy must contain the supported SNAP evidence fields only.'];
  }
  const errors = [];
  if (typeof value.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,126}[a-z0-9]$/.test(value.id)) {
    errors.push('Use a new lowercase income-policy version ID.');
  }
  if (value.program !== 'SNAP') errors.push('Income evidence policy is restricted to SNAP.');
  if (Object.hasOwn(value, 'jurisdictionCode')
    && value.jurisdictionCode !== jurisdictionCode) {
    errors.push(`Jurisdiction must match this agency’s configured ${jurisdictionCode} scope.`);
  }
  if (Object.hasOwn(value, 'documentRetention') && value.documentRetention !== null) {
    const retention = value.documentRetention;
    if (!matchesKeys(retention, ['retentionMonths', 'afterConsentWithdrawal', 'sources'])) {
      errors.push('documentRetention must include retentionMonths, afterConsentWithdrawal, and source citations.');
    } else {
      if (!integerIn(retention.retentionMonths, 36, 1200)) {
        errors.push('SNAP document retention must be at least 36 calendar months and no more than 1,200 months.');
      }
      if (retention.afterConsentWithdrawal !== 'restrict_staff_access_until_expiry') {
        errors.push('SNAP documents must become unavailable to staff after consent withdrawal and remain retained until their approved expiry.');
      }
      const validRetentionSources = Array.isArray(retention.sources)
        && retention.sources.length > 0 && retention.sources.length <= 20
        && retention.sources.every((source) => matchesKeys(source, ['title', 'url', 'level'])
          && typeof source.title === 'string' && source.title.trim().length >= 3 && source.title.length <= 200
          && validPublicHttpsUrl(source.url)
          && ['federal', 'state', 'local'].includes(source.level));
      if (!validRetentionSources) {
        errors.push('Provide 1 to 20 titled HTTPS citations for the document-retention rule.');
      } else {
        const levels = new Set(retention.sources.map((source) => source.level));
        if (!levels.has('federal')) errors.push('Include a federal authority for SNAP document retention.');
        if (jurisdictionCode !== 'US' && !levels.has('state') && !levels.has('local')) {
          errors.push('Include an applicable state or local retention authority for this agency’s jurisdiction.');
        }
      }
    }
  }
  if (!matchesKeys(value.effective, ['from', 'to']) || !isoDate(value.effective.from)
    || !isoDate(value.effective.to) || value.effective.from > value.effective.to) {
    errors.push('Effective dates must be real, ordered YYYY-MM-DD dates.');
  }
  if (!integerIn(value.maximumMonthlyAmount, 1, 1000000)) {
    errors.push('maximumMonthlyAmount must be a whole-dollar amount from 1 to 1,000,000.');
  }
  if (!Array.isArray(value.sources) || value.sources.length === 0 || value.sources.length > 20
    || value.sources.some((source) => !matchesKeys(source, ['title', 'url'])
      || typeof source.title !== 'string' || source.title.trim().length < 3 || source.title.length > 200
      || !validPublicHttpsUrl(source.url))) {
    errors.push('Provide 1 to 20 titled HTTPS citations. The app does not fetch or validate source content.');
  }
  return errors;
}

/** Validate the structure and scope of a standalone retention policy.
 * Citation relevance and legal interpretation still require human review.
 */
export function validateDocumentRetentionPolicy(value, { jurisdictionCode = 'US' } = {}) {
  const keys = ['id', 'program', 'jurisdictionCode', 'recordCategory', 'effective', 'documentRetention', 'sources'];
  if (!matchesKeys(value, keys)) return ['Retention policy package must contain the supported program, scope, dates, and authority fields only.'];
  const errors = [];
  if (typeof value.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,126}[a-z0-9]$/.test(value.id)) {
    errors.push('Use a new lowercase retention-policy version ID.');
  }
  if (!DOCUMENT_RETENTION_PROGRAMS.includes(value.program)) {
    errors.push('Retention policies are supported only for SNAP, MEDICAID, or TAX.');
  } else if (value.program === 'SNAP') {
    errors.push('SNAP retention remains managed by its SNAP-specific income-policy lifecycle.');
  }
  if (value.jurisdictionCode !== jurisdictionCode
    || (value.jurisdictionCode !== 'US' && !STATE_CODES.has(value.jurisdictionCode))) {
    errors.push(`Jurisdiction must match this agency’s configured ${jurisdictionCode} scope.`);
  }
  if (typeof value.recordCategory !== 'string'
    || !/^[a-z][a-z0-9_]{1,63}$/.test(value.recordCategory)) {
    errors.push('recordCategory must be a lowercase identifier for one specific kind of record.');
  }
  if (!matchesKeys(value.effective, ['from', 'to']) || !isoDate(value.effective.from)
    || !isoDate(value.effective.to) || value.effective.from > value.effective.to) {
    errors.push('Effective dates must be real, ordered YYYY-MM-DD dates.');
  }
  const retention = value.documentRetention;
  if (!matchesKeys(retention, ['retentionMonths', 'retentionStart', 'afterConsentWithdrawal', 'sources'])) {
    errors.push('documentRetention must include a period, start event, withdrawal handling, and reviewed source citations.');
  } else {
    if (!integerIn(retention.retentionMonths, 1, 1200)) {
      errors.push('retentionMonths must be a whole number from 1 to 1,200.');
    }
    if (!['upload_month', 'case_closed', 'return_period_closed'].includes(retention.retentionStart)) {
      errors.push('retentionStart must identify the legal event that begins the retention period.');
    }
    if (retention.afterConsentWithdrawal !== 'restrict_staff_access_until_expiry') {
      errors.push('Consent withdrawal must block staff access without silently changing the retention deadline.');
    }
    if (!Array.isArray(retention.sources) || retention.sources.length === 0 || retention.sources.length > 20
      || retention.sources.some((source) => !matchesKeys(source, ['title', 'url', 'level', 'scopeNote'])
        || typeof source.title !== 'string' || source.title.trim().length < 3 || source.title.length > 200
        || !validPublicHttpsUrl(source.url)
        || !new URL(source.url).hostname.endsWith('.gov')
        || !['federal', 'state', 'local'].includes(source.level)
        || typeof source.scopeNote !== 'string' || source.scopeNote.trim().length < 12 || source.scopeNote.length > 500)) {
      errors.push('Provide titled .gov citations with a level and a note explaining the authority’s record scope.');
    } else {
      const levels = new Set(retention.sources.map((source) => source.level));
      if (!levels.has('federal')) errors.push('Include an applicable federal authority for the record category.');
      if (jurisdictionCode !== 'US' && !levels.has('state') && !levels.has('local')) {
        errors.push('Include an applicable state or local authority for this agency’s jurisdiction.');
      }
    }
  }
  if (!Array.isArray(value.sources) || value.sources.length === 0 || value.sources.length > 20
    || value.sources.some((source) => !matchesKeys(source, ['title', 'url'])
      || typeof source.title !== 'string' || source.title.trim().length < 3 || source.title.length > 200
      || !validPublicHttpsUrl(source.url) || !new URL(source.url).hostname.endsWith('.gov'))) {
    errors.push('Provide 1 to 20 titled HTTPS citations from official government hosts.');
  }
  return errors;
}

