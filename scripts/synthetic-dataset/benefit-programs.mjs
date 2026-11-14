// Target workflows drawn from the existing portfolio inventory, not a claim
// that the corresponding state policies or authority connectors are live.
export const benefitScenarioRows = [
  ['TANF', 'family_intake', 'Family applies for cash assistance and related services', 'review_family_assistance', { child: true }],
  ['TANF', 'work_service_evidence', 'Training attendance differs from a participant declaration', 'resolve_service_evidence', { child: true, serviceConflict: true }],
  ['TANF', 'reported_change', 'Family reports a change; adverse action cannot precede required review', 'review_change_and_notice', { child: true, change: true }],
  ['LIHEAP', 'energy_application', 'Household applies for home-energy assistance with a utility bill', 'review_energy_assistance', {}],
  ['LIHEAP', 'shutoff_crisis', 'Shutoff notice triggers assessment of the applicable crisis pathway', 'review_crisis_pathway', { urgent: true }],
  ['LIHEAP', 'season_cycle', 'Application date and service season must be reconciled', 'review_program_cycle', { missing: true }],
  ['WIC', 'pregnant_participant', 'Pregnant participant requests nutrition services and appointment', 'review_wic_category', { pregnancy: true }],
  ['WIC', 'infant_household', 'Caregiver seeks infant nutrition support without merging Medicaid records', 'review_wic_category', { infant: true, child: true }],
  ['WIC', 'certification_followup', 'Certification follow-up and nutrition appointment require accessible contact', 'review_wic_followup', { renewal: true, language: true }],
  ['CHIP', 'child_coverage', 'Child requests coverage; household evidence stays CHIP-scoped', 'review_child_coverage', { child: true }],
  ['CHIP', 'other_insurance', 'Reported other coverage requires a program-specific assessment', 'review_other_coverage', { child: true, insured: true }],
  ['CHIP', 'renewal_change', 'Child coverage renewal includes income and household changes', 'review_coverage_renewal', { child: true, renewal: true, change: true }],
  ['CCDF', 'childcare_application', 'Working caregiver requests child-care assistance', 'review_childcare_assistance', { child: true }],
  ['CCDF', 'provider_waitlist', 'Requested provider has no capacity; preserve application and referral', 'review_provider_capacity', { child: true, waitlist: true }],
  ['CCDF', 'variable_schedule', 'Care needs differ across overnight and variable work schedules', 'review_care_schedule', { child: true, variable: true }],
  ['SECTION8', 'housing_waitlist', 'Household requests housing assistance; list entry is not a voucher award', 'review_housing_waitlist', { child: true, waitlist: true }],
  ['SECTION8', 'rent_and_inspection', 'Rent evidence and inspection status require independent checks', 'review_housing_evidence', { inspection: true }],
  ['SECTION8', 'recertification', 'Housing recertification must preserve historical rent and family facts', 'review_housing_recertification', { child: true, renewal: true }],
  ['LIFELINE', 'communications_assistance', 'Applicant requests communications assistance using independently supplied facts', 'review_lifeline_assistance', {}],
  ['LIFELINE', 'duplicate_claim', 'Possible duplicate enrollment is a review flag, not an automatic denial', 'review_duplicate_enrollment', { duplicateEnrollment: true }],
  ['LIFELINE', 'consent_missing', 'No permission to obtain eligibility evidence from another program', 'request_program_specific_authority', { missing: true }],
  ['TAX_PREP', 'earned_income_credit', 'Potential EITC claimant requires tax-year-specific residence and income checks', 'review_tax_credit', { child: true, credit: 'EITC' }],
  ['TAX_PREP', 'child_tax_credit', 'Potential CTC claimant requires tax-year-specific dependent and identification checks', 'review_tax_credit', { child: true, credit: 'CTC' }],
];

export function benefitFacts(program, flags, scope) {
  const common = { policyApproval: 'not_established', authorizedProgramScope: scope };
  switch (program) {
    case 'TANF': return { ...common, requestedService: 'cash_and_family_services', dependentChildren: 2,
      trainingHoursReported: 20, trainingHoursDocumented: flags.serviceConflict ? 12 : 20,
      childSupportCooperationReview: 'not_assessed' };
    case 'LIHEAP': return { ...common, heatingFuel: 'electric', utilityBalanceCents: 64000,
      shutoffNoticeReported: !!flags.urgent, noticeDate: flags.urgent ? '2026-11-10' : null,
      seasonPolicyId: null, duplicatePaymentCheck: 'required' };
    case 'WIC': return { ...common, participantCategoryCandidate: flags.pregnancy ? 'pregnant' : flags.infant ? 'infant' : 'child',
      nutritionAssessment: 'pending_authorized_professional', appointmentRequested: true,
      medicalDiagnosis: null };
    case 'CHIP': return { ...common, otherCoverageReported: !!flags.insured, childCoverageAssessment: 'pending',
      otherProgramDataImported: false };
    case 'CCDF': return { ...common, requestedCareHoursPerWeek: flags.variable ? 32 : 24,
      careSchedule: flags.variable ? 'variable_including_evening' : 'daytime',
      providerToken: `SYNTHETIC-PROVIDER:${scope}`, capacityConfirmed: flags.waitlist ? false : null,
      subsidyAuthorization: null };
    case 'SECTION8': return { ...common, housingAuthorityVerified: false, waitlistStatus: 'assessment_requested',
      contractRentCents: 145000, inspectionStatus: flags.inspection ? 'pending' : 'not_assessed',
      voucherIssued: false };
    case 'LIFELINE': return { ...common, householdEnrollmentConflictReported: !!flags.duplicateEnrollment,
      priorProgramEvidence: null, consentToExternalVerification: false, discountApplied: false };
    default: return null;
  }
}
