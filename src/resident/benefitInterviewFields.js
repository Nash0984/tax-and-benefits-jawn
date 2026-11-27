// Interview sequence and answer keys adapted from jawnarch's multi-benefit
// types.ts, AboutYouStep, HouseholdStep, IncomeEmploymentStep, HousingUtilitiesStep,
// HealthCoverageStep and ProgramSupplementsStep (a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89).
// This synthetic intake intentionally does not collect identity numbers, DOBs,
// contact details, account numbers, or tax records.
import { MAXIMUM_HOUSEHOLD_SIZE, MAXIMUM_MONTHLY_DOLLARS } from '../calculation/snapInputLimits.js';

export const INTERVIEW_STEPS = [
  'About you', 'Your household', 'Income and employment', 'Housing and utilities',
  'Health and coverage', 'Choose programs', 'Program questions', 'Documents', 'Review and sign',
];

const choices = (...options) => ({ type: 'choice', options });
// Upper limits restored after the 2026-11-26 commits removed them; out-of-range answers get a clear 400.
const amount = { type: 'amount', max: MAXIMUM_MONTHLY_DOLLARS };
const count = { type: 'count', max: 50 };
const yesNo = choices('Yes', 'No', 'Not sure');

export const INTERVIEW_FIELDS = [
  { key: 'firstName', label: 'Test first name', step: 0, type: 'text', required: true },
  { key: 'lastName', label: 'Test last name', step: 0, type: 'text', required: true },
  { key: 'county', label: 'County', step: 0, type: 'text', required: true },
  { key: 'city', label: 'City or town', step: 0, type: 'text' },
  { key: 'preferredLanguage', label: 'Preferred language', step: 0, type: 'text' },
  { key: 'householdSize', label: 'Number of people in your household, including you', step: 1, ...count, min: 1, max: MAXIMUM_HOUSEHOLD_SIZE, required: true },
  { key: 'children', label: 'Number of children in your household', step: 1, ...count, required: true },
  { key: 'employmentStatus', label: 'Employment status', step: 2, ...choices('Employed', 'Self-employed', 'Not employed', 'Other'), required: true },
  { key: 'grossMonthlyIncome', label: 'Total monthly household income before deductions (whole dollars)', step: 2, ...amount, required: true },
  { key: 'housingType', label: 'Housing arrangement', step: 3, ...choices('Rent', 'Own', 'Live with others', 'No fixed address', 'Other') },
  { key: 'monthlyRent', label: 'Monthly rent or mortgage (whole dollars)', step: 3, ...amount },
  { key: 'monthlyUtilityCosts', label: 'Monthly utility costs (whole dollars)', step: 3, ...amount },
  { key: 'heatingSource', label: 'Main heating source', step: 3, ...choices('Electricity', 'Natural gas', 'Fuel oil', 'Propane', 'Other', 'Not sure') },
  { key: 'currentHealthInsurance', label: 'Does anyone have health coverage?', step: 4, ...yesNo },
  { key: 'snapExpeditedLiquidResources', label: 'Available cash and bank balances (whole dollars)', step: 6, ...amount, programs: ['SNAP'] },
  { key: 'tanfWorkActivity', label: 'Current work or training activity', step: 6, ...choices('Working', 'Seeking work', 'In education or training', 'None', 'Other'), programs: ['TANF'] },
  { key: 'liheapProgramComponent', label: 'What type of energy help do you need?', step: 6, ...choices('Heating costs', 'Heating emergency', 'Not sure'), programs: ['LIHEAP'] },
  { key: 'childCoverageNeeded', label: 'Does a child in your household need health coverage?', step: 6, ...yesNo, programs: ['CHIP'] },
];

export function fieldsForPrograms(programs) {
  return INTERVIEW_FIELDS.filter((field) => !field.programs || field.programs.some((code) => programs.includes(code)));
}
