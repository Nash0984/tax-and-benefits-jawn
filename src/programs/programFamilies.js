// Public taxonomy for the existing portfolio's program families and local
// directory. A family is not an authority-specific eligibility/filing service.
const families = [
  ['SNAP', 'Food assistance (SNAP)', 'Food', 'Supplemental nutrition assistance with jurisdiction-specific policies and administering agencies.'],
  ['MEDICAID', 'Medicaid', 'Health coverage', 'Medical assistance with separate state, population and coverage pathways.'],
  ['TANF', 'Cash and family assistance (TANF)', 'Cash assistance', 'Family assistance and related services administered under their own authority.'],
  ['LIHEAP', 'Home energy assistance (LIHEAP)', 'Utility assistance', 'Home-energy assistance, including separately governed seasonal and crisis pathways.'],
  ['WIC', 'Nutrition services (WIC)', 'Food and nutrition', 'Nutrition services for eligible participants with program-specific assessment and appointments.'],
  ['CHIP', 'Children’s health coverage (CHIP)', 'Health coverage', 'Children’s coverage pathways that remain distinct from other health programs.'],
  ['CCDF', 'Child-care assistance', 'Child care', 'Child-care subsidies, providers and service schedules governed by the responsible jurisdiction.'],
  ['SECTION8', 'Housing assistance (Section 8)', 'Housing', 'Housing assistance and waitlist pathways requiring a specific housing authority.'],
  ['LIFELINE', 'Communications assistance (Lifeline)', 'Communications', 'Communications assistance with its own application and verification requirements.'],
  ['EITC', 'Earned Income Tax Credit', 'Tax credits', 'Tax-year and jurisdiction-specific earned-income credit review.'],
  ['CTC', 'Child Tax Credit', 'Tax credits', 'Tax-year-specific child and dependent credit review.'],
  ['VITA', 'Volunteer tax assistance (VITA)', 'Tax assistance', 'Volunteer preparation, independent review and authorized filing pathways.'],
  ['TAX_PREPARATION', 'Tax preparation and filing', 'Tax assistance', 'Tax preparation and filing workflows, subject to the required provider and authority approvals.'],
  ['TAX_ADMINISTRATION', 'Tax administration', 'Tax administration', 'Taxpayer account and administration workflows under the responsible taxing authority.'],
  ['SUMMER_EBT', 'Summer nutrition assistance', 'Food', 'Season-specific summer nutrition programs; application cycles must be checked.'],
  ['PRESCRIPTION_ASSISTANCE', 'Prescription assistance', 'Prescription assistance', 'Prescription assistance offered by a named jurisdiction or program.'],
  ['PROPERTY_TAX_RELIEF', 'Property-tax relief', 'Property-tax relief', 'Local exemptions, credits, deferrals and payment assistance with distinct rules.'],
  ['LOCAL_TAX_REFUND', 'Local tax refunds', 'Tax refunds', 'Refund claims administered by the responsible local taxing authority.'],
  ['BUSINESS_TAX_RELIEF', 'Business tax relief', 'Business tax relief', 'Jurisdiction-specific business tax exemptions and relief.'],
  ['UTILITY_ASSISTANCE', 'Water and utility assistance', 'Utility assistance', 'Local utility affordability programs and community-partner assistance.'],
  ['HOME_REPAIR', 'Home repair assistance', 'Home repair', 'Home repair and emergency repair programs with a named administering authority.'],
  ['LOCAL_IDENTITY', 'Municipal identification services', 'Local services', 'Municipal identification and related service-navigation pathways.'],
];

const localMembership = {
  'snap-pa': 'SNAP', 'medicaid-pa': 'MEDICAID', 'tanf-pa': 'TANF',
  'liheap-pa': 'LIHEAP', 'wic-pa': 'WIC', 'chip-pa': 'CHIP',
  'sun-bucks-pa': 'SUMMER_EBT', 'pace-pa': 'PRESCRIPTION_ASSISTANCE',
  'phl-homestead': 'PROPERTY_TAX_RELIEF', 'phl-loop': 'PROPERTY_TAX_RELIEF',
  'phl-low-income-freeze': 'PROPERTY_TAX_RELIEF', 'phl-senior-freeze': 'PROPERTY_TAX_RELIEF',
  'phl-installment-plan': 'PROPERTY_TAX_RELIEF', 'phl-oopa': 'PROPERTY_TAX_RELIEF',
  'phl-tax-deferral': 'PROPERTY_TAX_RELIEF', 'phl-active-duty-credit': 'PROPERTY_TAX_RELIEF',
  'phl-catastrophic-loss': 'PROPERTY_TAX_RELIEF', 'phl-nonprofit-exemption': 'PROPERTY_TAX_RELIEF',
  'phl-wage-tax-refund': 'LOCAL_TAX_REFUND', 'phl-birt-exemption': 'BUSINESS_TAX_RELIEF',
  'phl-water-assistance': 'UTILITY_ASSISTANCE', 'phl-wrap-candidate': 'UTILITY_ASSISTANCE',
  'phl-splash-candidate': 'UTILITY_ASSISTANCE', 'uesf-utility-grants': 'UTILITY_ASSISTANCE',
  'phl-bsrp': 'HOME_REPAIR', 'phl-city-id': 'LOCAL_IDENTITY', 'tribal-tanf-referral': 'TANF',
};

export function listProgramFamilies() {
  return families.map(([id, name, category, summary]) => ({ id, name, category, summary }));
}

export function familyForLocalProgram(id) {
  const familyId = localMembership[id];
  const row = families.find(([candidate]) => candidate === familyId);
  if (!row) throw new Error(`Local program needs an explicit family mapping: ${id}`);
  return { familyId, familyName: row[1] };
}
