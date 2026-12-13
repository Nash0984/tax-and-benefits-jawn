INSERT INTO platform_agency_registry (
  agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
  identity_checked_on,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), legal_name, display_name, source_url, citation, quote,
  '2026-12-08', 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM (
  SELECT 'Pennsylvania Department of Human Services' AS legal_name,
    'Department of Human Services' AS display_name,
    'https://www.pa.gov/agencies/dhs/departments-offices' AS source_url,
    'Departments & Offices, page title' AS citation,
    'Department of Human Services' AS quote
  UNION ALL SELECT 'Pennsylvania Department of Health',
    'Department of Health',
    'https://www.pa.gov/agencies/health/bureaus-and-offices',
    'Bureaus and Offices, Contact the Department of Health',
    'Contact the Department of Health'
  UNION ALL SELECT 'Pennsylvania Department of Aging',
    'Department of Aging',
    'https://www.pa.gov/agencies/aging/aging-programs-and-services',
    'Aging Programs and Services, department program statement',
    'The Department of Aging provides many programs to help older adults stay happy and healthy at home and in their communities.'
  UNION ALL SELECT 'Pennsylvania Department of Revenue',
    'Department of Revenue',
    'https://www.pa.gov/agencies/revenue',
    'Department of Revenue, mission statement',
    'Our mission is to fairly, efficiently, and accurately administer Pennsylvania tax and Lottery programs.'
  UNION ALL SELECT 'Pennsylvania Department of Labor & Industry',
    'Department of Labor & Industry',
    'https://www.pa.gov/agencies/dli',
    'Department of Labor and Industry, page heading',
    'Department of Labor and Industry'
) agencies
WHERE NOT EXISTS (
  SELECT 1 FROM platform_agency_registry existing
  WHERE existing.legal_name=agencies.legal_name COLLATE NOCASE
);

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', checked_on, effective_from, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-09T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'snap' AS program_code, '2026-12-08' AS checked_on, NULL AS effective_from,
    'https://www.pa.gov/agencies/dhs/departments-offices' AS source_url,
    'Departments & Offices, Additional OIM Resources' AS citation,
    'All these programs are administered locally at the county assistance offices (CAO) found across Pennsylvania.' AS quote
  UNION ALL SELECT 'tanf', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Additional OIM Resources',
    'All these programs are administered locally at the county assistance offices (CAO) found across Pennsylvania.'
  UNION ALL SELECT 'liheap', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Additional OIM Resources',
    'All these programs are administered locally at the county assistance offices (CAO) found across Pennsylvania.'
  UNION ALL SELECT 'child-welfare', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Child Welfare',
    'Pennsylvania''s child welfare system is county-administered and state-supervised.'
  UNION ALL SELECT 'summer-ebt', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/resources/summer-ebt',
    'SUN Bucks: Pennsylvania’s Summer EBT program',
    'SUN Bucks: Pennsylvania’s Summer EBT program'
  UNION ALL SELECT 'medicaid', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Additional OMAP Resources',
    'The Office of Medical Assistance Programs (OMAP) administers Pennsylvania''s Medicaid program, which is the joint state and federal Medical Assistance program that provides coverage for health care for eligible Pennsylvania residents.'
  UNION ALL SELECT 'chip', '2026-12-09', '2015-12-20',
    'https://www.pa.gov/content/dam/copapwp-pagov/en/dhs/documents/docs/publications/documents/2023-medicaid-state-plan/2026-09-08-pa-chip-state-plan-september-2026.pdf',
    'PA Title XXI Child Health Plan (signed Sept. 2, 2026), Section 2; Act 84 of 2015 (40 P.S. § 991.2301-A et seq., eff. Dec. 20, 2015)',
    'CHIP is administered by the Pennsylvania Department of Human Services through individual contracts with eight health insurance companies (hereinafter referred to as Managed Care Organizations (MCOs)).'
  UNION ALL SELECT 'child-care-assistance-ccdf', '2026-12-09', '2023-12-16',
    'https://www.pacodeandbulletin.gov/secure/pabulletin/data/vol53/53-50/1752.html',
    '55 Pa. Code Chapter 3042, Subsidized Child Care Eligibility, Final-Form Rulemaking, 53 Pa.B. 7827 (eff. Dec. 16, 2023); 62 P.S. §§ 201(2), 403(b), 403.1',
    'The purpose of this final-form rulemaking is to update the Department''s requirements for the Child Care Works (CCW) program, which is the Department''s subsidized child care program.'
) scopes
WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=scopes.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', '2026-12-08', effective_from, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'spbp' AS program_code, NULL AS effective_from,
    'https://www.pa.gov/agencies/health/diseases-conditions/infectious-disease/hiv/special-pharmaceutical-benefits' AS source_url,
    'Special Pharmaceutical Benefits, paper application instructions' AS citation,
    'A person may return a completed paper application to the Department of Health, Special Pharmaceutical Benefits Program.' AS quote
  UNION ALL SELECT 'crdp', NULL,
    'https://www.pa.gov/agencies/health/diseases-conditions/chronic-disease/chronic-renal-disease',
    'Chronic Renal Disease, enrollment application',
    'Then print the application, complete by hand and return your application and required documents to: Pennsylvania Department of Health Eligibility Unit.'
  UNION ALL SELECT 'wic', '2025-06-23',
    'https://wic.health.pa.gov/pawic/documents/PoliciesAndProcedures/3.06%20Program%20Eligibility.pdf',
    'Pennsylvania WIC Policy Manual, 3.06 Program Eligibility, policy header',
    'PENNSYLVANIA DEPARTMENT OF HEALTH Policy Number: 3.06 WIC State Agency USDA Approval Date: April 24, 2025 State Effective Date: June 23, 2025.'
) scopes
WHERE legal_name='Pennsylvania Department of Health' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=scopes.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', checked_on, effective_from, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-09T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'pa-medi' AS program_code, '2026-12-08' AS checked_on, NULL AS effective_from,
    'https://www.pa.gov/services/aging/request-help-understanding---enrolling-in-medicare-and-filing-ap' AS source_url,
    'Get Local Help with Medicare' AS citation,
    'PA MEDI is a statewide service operated by the Pennsylvania Department of Aging and is the known and trusted local resource for Medicare help.' AS quote
  UNION ALL SELECT 'pace', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/aging/aging-programs-and-services/pace-program',
    'Pharmaceutical Assistance Contract for the Elderly (PACE) Program',
    'Pennsylvania’s PACE and PACENET programs help qualified residents, age 65 and up, get prescription medicine at a lower cost.'
  UNION ALL SELECT 'pacenet', '2026-12-09', '2006-07-07',
    'https://www.legis.state.pa.us/cfdocs/legis/LI/uconsCheck.cfm?txtType=HTM&yr=1971&sessInd=0&smthLwInd=0&act=91&chpt=5&sctn=19&subsctn=0',
    'State Lottery Law, Act of Aug. 26, 1971 (P.L. 351, No. 91), Chapter 5, Section 519(a) (72 P.S. § 3761-519, as amended by Act 111 of 2006, eff. July 7, 2006)',
    'There is hereby established within the department a program to be known as the Pharmaceutical Assistance Contract for the Elderly Needs Enhancement Tier (PACENET).'
  UNION ALL SELECT 'pace-clearinghouse', '2026-12-08', NULL,
    'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/aging-programs-and-services/pace/pace%20provider%20guide%202025.pdf',
    'PACE Provider Guide 2025, The Clearinghouse',
    'The Clearinghouse, administered by the Department of Aging, is available to Pennsylvania residents who are ineligible for other pharmaceutical assistance programs including PACE and PACENET.'
  UNION ALL SELECT 'options', '2026-12-09', '2015-01-01',
    'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/resources-for-aging-professionals/policy-and-procedure-manual/chapter-i-administration/chapter%20i%20-%20administration.pdf',
    'Aging Service Policy and Procedure Manual, Chapter I: Administration (APD 15-01-06, eff. Jan. 1, 2015), Section I (State Administrative Authority) and Section II (OPTIONS Program)',
    'The Department administers a comprehensive State Plan for services, programs and activities for older Pennsylvanians. Services are carried out through Area Agencies on Aging and other entities as authorized in accordance with the Older Americans Act and Pennsylvania Statute (Act 70).'
  UNION ALL SELECT 'caregiver-support', '2026-12-09', '1992-07-11',
    'https://www.pacodeandbulletin.gov/secure/pacode/data/006/chapter20/s20.11.html',
    '6 Pa. Code § 20.11, Administrative functions and responsibilities of the Department (22 Pa.B. 3697, eff. July 11, 1992); Family Caregiver Support Act, 62 P.S. §§ 3061-3068',
    'The Department will administer the Program under contract with area agencies on aging.'
) scopes
WHERE legal_name='Pennsylvania Department of Aging' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=scopes.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', '2026-12-08', NULL, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'tax-pa40' AS program_code,
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax' AS source_url,
    'Personal Income Tax, Filing a PA-40 Personal Income Tax Return' AS citation,
    'Pennsylvanians have the option to submit PA Personal Income Tax returns online with the Department of Revenue''s myPATH system.' AS quote
  UNION ALL SELECT 'wptc',
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/working-pennsylvanians-tax-credit',
    'Working Pennsylvanians Tax Credit, how to claim',
    'The Department of Revenue will automatically calculate your WPTC and apply it to reduce your PA taxes or increase your refund.'
  UNION ALL SELECT 'tax-forgiveness',
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/tax-forgiveness',
    'Tax Forgiveness, how to receive Tax Forgiveness',
    'To receive Tax Forgiveness, you must file a PA income tax return and complete PA Schedule SP.'
  UNION ALL SELECT 'child-dependent-care-credit',
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/child-and-dependent-care-credit',
    'Child and Dependent Care Credit, how to apply',
    'One easy way to file your PA-40 and the Schedule DC is to use myPATH, the Department of Revenue''s free online filing system.'
  UNION ALL SELECT 'ptrr',
    'https://www.pa.gov/agencies/revenue/ptrr',
    'Property Tax/Rent Rebate Program, Overview',
    'The Property Tax/Rent Rebate Program supports homeowners and renters across Pennsylvania.'
) programs
WHERE legal_name='Pennsylvania Department of Revenue' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=programs.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'unemployment-insurance', 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/agencies/dli/programs-services/unemployment',
  'Unemployment, Frequently Asked Questions',
  'In Pennsylvania, most employment is covered by the UC program.',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Labor & Industry' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='unemployment-insurance' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_program_relationships (
  relationship_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', checked_on, effective_from, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-09T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'oversight_authority' AS role, 'tanf' AS program_code, '2026-12-08' AS checked_on, NULL AS effective_from,
    'https://www.pa.gov/agencies/dhs/departments-offices' AS source_url,
    'Departments & Offices, Additional OIM Resources' AS citation,
    'The Office of Income Maintenance is responsible for the oversight of the: Temporary Assistance for Needy Families cash assistance program, also referred to as TANF,' AS quote
  UNION ALL SELECT 'oversight_authority', 'snap', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Additional OIM Resources',
    'The Office of Income Maintenance is responsible for the oversight of the: Supplemental Nutrition Assistance Program, known as SNAP,'
  UNION ALL SELECT 'oversight_authority', 'liheap', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Additional OIM Resources',
    'The Office of Income Maintenance is responsible for the oversight of the: Home heating assistance, known as the LIHEAP program,'
  UNION ALL SELECT 'program_administrator', 'medicaid', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Additional OMAP Resources',
    'The Office of Medical Assistance Programs (OMAP) administers Pennsylvania''s Medicaid program, which is the joint state and federal Medical Assistance program that provides coverage for health care for eligible Pennsylvania residents.'
  UNION ALL SELECT 'oversight_authority', 'child-welfare', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/departments-offices',
    'Departments & Offices, Child Welfare',
    'Pennsylvania''s child welfare system is county-administered and state-supervised.'
  UNION ALL SELECT 'application_processor', 'summer-ebt', '2026-12-08', NULL,
    'https://www.pa.gov/agencies/dhs/resources/summer-ebt',
    'Summer EBT, SUN Bucks application',
    'To apply for SUN Bucks, households will need to complete a SUN Bucks application through DHS.'
  UNION ALL SELECT 'program_administrator', 'chip', '2026-12-09', '2015-12-20',
    'https://www.pa.gov/content/dam/copapwp-pagov/en/dhs/documents/docs/publications/documents/2023-medicaid-state-plan/2026-09-08-pa-chip-state-plan-september-2026.pdf',
    'PA Title XXI Child Health Plan (signed Sept. 2, 2026), Section 2; Act 84 of 2015 (40 P.S. § 991.2301-A et seq., eff. Dec. 20, 2015)',
    'CHIP is administered by the Pennsylvania Department of Human Services through individual contracts with eight health insurance companies (hereinafter referred to as Managed Care Organizations (MCOs)).'
  UNION ALL SELECT 'program_administrator', 'child-care-assistance-ccdf', '2026-12-09', '2023-12-16',
    'https://www.pacodeandbulletin.gov/secure/pabulletin/data/vol53/53-50/1752.html',
    '55 Pa. Code Chapter 3042, Subsidized Child Care Eligibility, Final-Form Rulemaking, 53 Pa.B. 7827 (eff. Dec. 16, 2023); 62 P.S. §§ 201(2), 403(b), 403.1',
    'The purpose of this final-form rulemaking is to update the Department''s requirements for the Child Care Works (CCW) program, which is the Department''s subsidized child care program.'
) relationships
WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_program_relationships existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=relationships.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE
      AND existing.agency_role=relationships.role AND existing.status='recorded'
  );

INSERT INTO platform_agency_program_relationships (
  relationship_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', '2026-12-08', effective_from, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'state_agency' AS role, 'wic' AS program_code, '2025-06-23' AS effective_from,
    'https://wic.health.pa.gov/pawic/documents/PoliciesAndProcedures/3.06%20Program%20Eligibility.pdf' AS source_url,
    'Pennsylvania WIC Policy Manual, 3.06 Program Eligibility, policy header' AS citation,
    'PENNSYLVANIA DEPARTMENT OF HEALTH Policy Number: 3.06 WIC State Agency USDA Approval Date: April 24, 2025 State Effective Date: June 23, 2025.' AS quote
  UNION ALL SELECT 'application_processor', 'spbp', NULL,
    'https://www.pa.gov/agencies/health/diseases-conditions/infectious-disease/hiv/special-pharmaceutical-benefits',
    'Special Pharmaceutical Benefits, paper application instructions',
    'A person may return a completed paper application to the Department of Health, Special Pharmaceutical Benefits Program.'
  UNION ALL SELECT 'application_processor', 'crdp', NULL,
    'https://www.pa.gov/agencies/health/diseases-conditions/chronic-disease/chronic-renal-disease',
    'Chronic Renal Disease, enrollment application',
    'Then print the application, complete by hand and return your application and required documents to: Pennsylvania Department of Health Eligibility Unit.'
) relationships
WHERE legal_name='Pennsylvania Department of Health' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_program_relationships existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=relationships.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE
      AND existing.agency_role=relationships.role AND existing.status='recorded'
  );

INSERT INTO platform_agency_program_relationships (
  relationship_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', checked_on, effective_from, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-09T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'oversight_authority' AS role, 'pace' AS program_code, '2026-12-08' AS checked_on, NULL AS effective_from,
    'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/aging-programs-and-services/pace/pace%20provider%20guide%202025.pdf' AS source_url,
    'PACE Provider Guide 2025, Background' AS citation,
    'Financed with Pennsylvania state lottery funds, PACE Program daily operations are administered by Prime Therapeutics State Government Solutions LLC, following the guidelines of and reporting to the Pennsylvania Department of Aging (PDA).' AS quote
  UNION ALL SELECT 'state_agency', 'pa-medi', '2026-12-08', NULL,
    'https://www.pa.gov/services/aging/request-help-understanding---enrolling-in-medicare-and-filing-ap',
    'Get Local Help with Medicare',
    'PA MEDI is a statewide service operated by the Pennsylvania Department of Aging and is the known and trusted local resource for Medicare help.'
  UNION ALL SELECT 'program_administrator', 'pace-clearinghouse', '2026-12-08', NULL,
    'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/aging-programs-and-services/pace/pace%20provider%20guide%202025.pdf',
    'PACE Provider Guide 2025, The Clearinghouse',
    'The Clearinghouse, administered by the Department of Aging, is available to Pennsylvania residents who are ineligible for other pharmaceutical assistance programs including PACE and PACENET.'
  UNION ALL SELECT 'oversight_authority', 'options', '2026-12-09', '2015-01-01',
    'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/resources-for-aging-professionals/policy-and-procedure-manual/chapter-i-administration/chapter%20i%20-%20administration.pdf',
    'Aging Service Policy and Procedure Manual, Chapter I: Administration (APD 15-01-06, eff. Jan. 1, 2015), Section I (State Administrative Authority) and Section II (OPTIONS Program)',
    'The Department administers a comprehensive State Plan for services, programs and activities for older Pennsylvanians. Services are carried out through Area Agencies on Aging and other entities as authorized in accordance with the Older Americans Act and Pennsylvania Statute (Act 70).'
  UNION ALL SELECT 'program_administrator', 'caregiver-support', '2026-12-09', '1992-07-11',
    'https://www.pacodeandbulletin.gov/secure/pacode/data/006/chapter20/s20.11.html',
    '6 Pa. Code § 20.11, Administrative functions and responsibilities of the Department (22 Pa.B. 3697, eff. July 11, 1992); Family Caregiver Support Act, 62 P.S. §§ 3061-3068',
    'The Department will administer the Program under contract with area agencies on aging.'
  UNION ALL SELECT 'program_administrator', 'pacenet', '2026-12-09', '2006-07-07',
    'https://www.legis.state.pa.us/cfdocs/legis/LI/uconsCheck.cfm?txtType=HTM&yr=1971&sessInd=0&smthLwInd=0&act=91&chpt=5&sctn=19&subsctn=0',
    'State Lottery Law, Act of Aug. 26, 1971 (P.L. 351, No. 91), Chapter 5, Section 519(a) (72 P.S. § 3761-519, as amended by Act 111 of 2006, eff. July 7, 2006)',
    'There is hereby established within the department a program to be known as the Pharmaceutical Assistance Contract for the Elderly Needs Enhancement Tier (PACENET).'
) relationships
WHERE legal_name='Pennsylvania Department of Aging' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_program_relationships existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=relationships.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE
      AND existing.agency_role=relationships.role AND existing.status='recorded'
  );

INSERT INTO platform_agency_program_relationships (
  relationship_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', '2026-12-08', NULL, NULL,
  source_url, citation, quote, 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'application_processor' AS role, 'tax-pa40' AS program_code,
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax' AS source_url,
    'Personal Income Tax, Filing a PA-40 Personal Income Tax Return' AS citation,
    'Pennsylvanians have the option to submit PA Personal Income Tax returns online with the Department of Revenue''s myPATH system.' AS quote
  UNION ALL SELECT 'program_administrator', 'wptc',
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/working-pennsylvanians-tax-credit',
    'Working Pennsylvanians Tax Credit, how to claim',
    'The Department of Revenue will automatically calculate your WPTC and apply it to reduce your PA taxes or increase your refund.'
  UNION ALL SELECT 'application_processor', 'tax-forgiveness',
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/tax-forgiveness',
    'Tax Forgiveness, how to receive Tax Forgiveness',
    'To receive Tax Forgiveness, you must file a PA income tax return and complete PA Schedule SP.'
  UNION ALL SELECT 'application_processor', 'child-dependent-care-credit',
    'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/child-and-dependent-care-credit',
    'Child and Dependent Care Credit, how to apply',
    'One easy way to file your PA-40 and the Schedule DC is to use myPATH, the Department of Revenue''s free online filing system.'
  UNION ALL SELECT 'program_administrator', 'ptrr',
    'https://www.pa.gov/agencies/revenue/newsroom/reminder--deadline-for-expanded-property-tax-rent-rebate-program-is-december-31',
    'Property Tax/Rent Rebate Program, administration',
    'DOR, which administers the PTRR program, is working to make sure as many people as possible benefit from the program''s expansion.'
) relationships
WHERE legal_name='Pennsylvania Department of Revenue' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_program_relationships existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=relationships.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE
      AND existing.agency_role=relationships.role AND existing.status='recorded'
  );

INSERT INTO platform_agency_program_relationships (
  relationship_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'application_processor', 'unemployment-insurance', 'pa',
  '2026-12-08', NULL, NULL,
  'https://www.pa.gov/services/dli/apply-for-unemployment-compensation-benefits',
  'Apply for Unemployment Compensation Benefits, Eligibility',
  'Eligibility is determined by L&I after you apply — based on your earnings, employment history, and separation from work.',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Labor & Industry' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_program_relationships existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='unemployment-insurance' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE
      AND existing.agency_role='application_processor' AND existing.status='recorded'
  );

INSERT INTO platform_agency_services (
  service_id,agency_id,service_key,service_name,service_kind,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), agency_id, service_key, service_name, 'local_registry_service', 'configured',
  'system:database-seed','2026-12-08T00:00:00.000Z','system:database-seed','2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (
  SELECT 'pa-dhs' AS service_key, 'Pennsylvania Department of Human Services service' AS service_name
  UNION ALL SELECT 'pa-health','Pennsylvania Department of Health service'
  UNION ALL SELECT 'pa-aging','Pennsylvania Department of Aging service'
  UNION ALL SELECT 'pa-revenue','Pennsylvania Department of Revenue service'
  UNION ALL SELECT 'pa-labor-industry','Pennsylvania Department of Labor & Industry service'
) services
WHERE legal_name=CASE services.service_key
    WHEN 'pa-dhs' THEN 'Pennsylvania Department of Human Services'
    WHEN 'pa-health' THEN 'Pennsylvania Department of Health'
    WHEN 'pa-aging' THEN 'Pennsylvania Department of Aging'
    WHEN 'pa-revenue' THEN 'Pennsylvania Department of Revenue'
    ELSE 'Pennsylvania Department of Labor & Industry'
  END COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_services existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
       OR existing.service_key=services.service_key COLLATE NOCASE
  );

INSERT INTO platform_agency_rule_attributions (
  attribution_id,agency_id,rule_id,program_code,jurisdiction_code,agency_role,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'fr-pa-wic-chip-adjunct-eligibility', 'wic', 'pa', 'rule_issuer',
  '2026-12-09', '2025-06-23', NULL,
  'https://wic.health.pa.gov/pawic/documents/PoliciesAndProcedures/3.06%20Program%20Eligibility.pdf',
  'Pennsylvania WIC Policy Manual, Policy 3.06, Program Eligibility, Section C.5.h (effective June 23, 2025)',
  'Children’s Health Insurance Program (CHIP) does not make a participant or family adjunctively eligible.',
  'recorded', 'system:database-seed', '2026-12-09T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Health' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_rule_attributions existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.rule_id='fr-pa-wic-chip-adjunct-eligibility' COLLATE NOCASE
      AND existing.program_code='wic' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE
      AND existing.agency_role='rule_issuer'
      AND existing.status='recorded'
  );
