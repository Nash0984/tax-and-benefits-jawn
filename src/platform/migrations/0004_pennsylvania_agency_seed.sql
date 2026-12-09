ALTER TABLE platform_agency_jurisdiction_authorities ADD COLUMN program_code TEXT;

CREATE INDEX platform_agency_jurisdiction_authorities_program_scope
  ON platform_agency_jurisdiction_authorities(agency_id, status, jurisdiction_code, program_code);

INSERT INTO platform_agency_registry (
  agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
  identity_quote_sha256,identity_checked_on,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), 'Pennsylvania Department of Human Services', 'Department of Human Services',
  'https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, page title',
  'Department of Human Services',
  '4e0191faa04bdec2e1842dbf42d0699a7397d7c5fd7ed1b9b206a13d441082a5',
  '2026-12-08', 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
WHERE NOT EXISTS (
  SELECT 1 FROM platform_agency_registry WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
);

INSERT INTO platform_agency_registry (
  agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
  identity_quote_sha256,identity_checked_on,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), 'Pennsylvania Department of Health', 'Department of Health',
  'https://www.pa.gov/agencies/health/bureaus-and-offices',
  'Bureaus and Offices, Contact the Department of Health',
  'Contact the Department of Health',
  '299680f59f32a0c95b471eac3468e8802cd6de73bd104e2592a7724b03f7f372',
  '2026-12-08', 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
WHERE NOT EXISTS (
  SELECT 1 FROM platform_agency_registry WHERE legal_name='Pennsylvania Department of Health' COLLATE NOCASE
);

INSERT INTO platform_agency_registry (
  agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
  identity_quote_sha256,identity_checked_on,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), 'Pennsylvania Department of Aging', 'Department of Aging',
  'https://www.pa.gov/agencies/aging/aging-programs-and-services',
  'Aging Programs and Services, department program statement',
  'The Department of Aging provides many programs to help older adults stay happy and healthy at home and in their communities.',
  '8279d0ebbba5a9cf15f79fa2c140e066dfd92a70ebb8f80ce1a4e9273f9c7e6e',
  '2026-12-08', 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
WHERE NOT EXISTS (
  SELECT 1 FROM platform_agency_registry WHERE legal_name='Pennsylvania Department of Aging' COLLATE NOCASE
);

INSERT INTO platform_agency_registry (
  agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
  identity_quote_sha256,identity_checked_on,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), 'Pennsylvania Department of Revenue', 'Department of Revenue',
  'https://www.pa.gov/agencies/revenue',
  'Department of Revenue, mission statement',
  'Our mission is to fairly, efficiently, and accurately administer Pennsylvania tax and Lottery programs.',
  '279a0e1f69681be7e906902cee11c3c5384b640d7ce6abaa75b2adc662d9b2f0',
  '2026-12-08', 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
WHERE NOT EXISTS (
  SELECT 1 FROM platform_agency_registry WHERE legal_name='Pennsylvania Department of Revenue' COLLATE NOCASE
);

INSERT INTO platform_agency_registry (
  agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
  identity_quote_sha256,identity_checked_on,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), 'Pennsylvania Department of Labor & Industry', 'Department of Labor & Industry',
  'https://www.pa.gov/agencies/dli',
  'Department of Labor and Industry, page heading',
  'Department of Labor and Industry',
  'abdca84e095848b17a65054a7b8cdec4182185fdee9268342cb7292a7a9597e0',
  '2026-12-08', 'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
WHERE NOT EXISTS (
  SELECT 1 FROM platform_agency_registry WHERE legal_name='Pennsylvania Department of Labor & Industry' COLLATE NOCASE
);

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, Additional OIM Resources',
  'All these programs are administered locally at the county assistance offices (CAO) found across Pennsylvania.',
  '1cc69c80e9aacf499c3044df7e026c9416731adf6830d98ceddeb443be298bfc',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'snap' AS program_code UNION ALL SELECT 'tanf' UNION ALL SELECT 'liheap') programs
WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=programs.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'child-welfare', 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, Child Welfare',
  'Pennsylvania''s child welfare system is county-administered and state-supervised.',
  '57a11baa14afd2a56edd9be64d30b34de4f43f5e9306790e200074a3ae0804cf',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='child-welfare' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'summer-ebt', 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/agencies/dhs/resources/summer-ebt',
  'SUN Bucks: Pennsylvania’s Summer EBT program',
  'SUN Bucks: Pennsylvania’s Summer EBT program',
  'c22ed7c94bda0ce429d5d6fb8ce33f03542b1f8f0412acf64c55045eca194e07',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='summer-ebt' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'medicaid', 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, Additional OMAP Resources',
  'The Office of Medical Assistance Programs (OMAP) administers Pennsylvania''s Medicaid program, which is the joint state and federal Medical Assistance program that provides coverage for health care for eligible Pennsylvania residents.',
  '8dfc871907efd80b61c147ce5100fd4a6620e4925ac210deaae5e604254601bf',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='medicaid' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', '2026-12-08', NULL, NULL,
  source_url,citation,quote,quote_sha256,'recorded','system:database-seed','2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'spbp' AS program_code,
  'https://www.pa.gov/agencies/health/diseases-conditions/infectious-disease/hiv/special-pharmaceutical-benefits' AS source_url,
  'Special Pharmaceutical Benefits, paper application instructions' AS citation,
  'A person may return a completed paper application to the Department of Health, Special Pharmaceutical Benefits Program.' AS quote,
  '3741966c12c8db288001de6b81d361e7c497f96c1c79190f27f6a589f38eebf8' AS quote_sha256
  UNION ALL SELECT 'crdp',
  'https://www.pa.gov/agencies/health/diseases-conditions/chronic-disease/chronic-renal-disease',
  'Chronic Renal Disease, enrollment application',
  'Then print the application, complete by hand and return your application and required documents to: Pennsylvania Department of Health Eligibility Unit.',
  '0c42917e0503c3ef7f5088b119d5f4e294a3433d992c06be270ee5b208845ef9') scopes
WHERE legal_name='Pennsylvania Department of Health' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=scopes.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'wic', 'pa', 'statewide', '2026-12-08', '2025-06-23', NULL,
  'https://wic.health.pa.gov/pawic/documents/PoliciesAndProcedures/3.06%20Program%20Eligibility.pdf',
  'Pennsylvania WIC Policy Manual, 3.06 Program Eligibility, policy header',
  'PENNSYLVANIA DEPARTMENT OF HEALTH Policy Number: 3.06 WIC State Agency USDA Approval Date: April 24, 2025 State Effective Date: June 23, 2025.',
  '8b87f6cd0d892c252b3a8883e21eedc9f9dfa43a26bd4df892b0346b20335856',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Health' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='wic' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'pa-medi', 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/services/aging/request-help-understanding---enrolling-in-medicare-and-filing-ap',
  'Get Local Help with Medicare',
  'PA MEDI is a statewide service operated by the Pennsylvania Department of Aging and is the known and trusted local resource for Medicare help.',
  'a030df73904a09451b15a4c8cca158916e4f9b156ee5a12dda54056ed2af3aae',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Aging' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='pa-medi' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/agencies/aging/aging-programs-and-services/pace-program',
  'Pharmaceutical Assistance Contract for the Elderly (PACE) Program',
  'Pennsylvania’s PACE and PACENET programs help qualified residents, age 65 and up, get prescription medicine at a lower cost.',
  'a6d60e48d330304fd89b79ca97dc9ca1d43fa3b7d546b65a1a45fb63dd94bc9f',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'pace' AS program_code UNION ALL SELECT 'pacenet') programs
WHERE legal_name='Pennsylvania Department of Aging' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=programs.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'pace-clearinghouse', 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/aging-programs-and-services/pace/pace%20provider%20guide%202025.pdf',
  'PACE Provider Guide 2025, The Clearinghouse',
  'The Clearinghouse, administered by the Department of Aging, is available to Pennsylvania residents who are ineligible for other pharmaceutical assistance programs including PACE and PACENET.',
  'f0a110fcc82db7b652d75240f6db928631744100f72d001f22d41a77d6caaa73',
  'recorded', 'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
WHERE legal_name='Pennsylvania Department of Aging' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code='pace-clearinghouse' COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', 'statewide', '2026-12-08', NULL, NULL,
  source_url,citation,quote,quote_sha256,'recorded','system:database-seed','2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'tax-pa40' AS program_code,
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax' AS source_url,
  'Personal Income Tax, Filing a PA-40 Personal Income Tax Return' AS citation,
  'Pennsylvanians have the option to submit PA Personal Income Tax returns online with the Department of Revenue''s myPATH system.' AS quote,
  '6e05639ef12df1732b3cb7e2375fba7f6efdfee7b4bdaa0145b3bf565ed493cb' AS quote_sha256
  UNION ALL SELECT 'wptc',
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/working-pennsylvanians-tax-credit',
  'Working Pennsylvanians Tax Credit, how to claim',
  'The Department of Revenue will automatically calculate your WPTC and apply it to reduce your PA taxes or increase your refund.',
  '1b191cb696722ecdb330293a99d4a13890d29e632bbad8d72155893de41f916f'
  UNION ALL SELECT 'tax-forgiveness',
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/tax-forgiveness',
  'Tax Forgiveness, how to receive Tax Forgiveness',
  'To receive Tax Forgiveness, you must file a PA income tax return and complete PA Schedule SP.',
  'e31c0aae588bcdb1ecda8e1e45dd25ba8b7ef85bed62d6cc127c67d400658c9a'
  UNION ALL SELECT 'child-dependent-care-credit',
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/child-and-dependent-care-credit',
  'Child and Dependent Care Credit, how to apply',
  'One easy way to file your PA-40 and the Schedule DC is to use myPATH, the Department of Revenue''s free online filing system.',
  '123fb3bd0cdca317802ccec885b6c13f4f5be5ecbb9073bdee3282bc6d480779'
  UNION ALL SELECT 'ptrr',
  'https://www.pa.gov/agencies/revenue/ptrr',
  'Property Tax/Rent Rebate Program, Overview',
  'The Property Tax/Rent Rebate Program supports homeowners and renters across Pennsylvania.',
  '6aefbf9374220d0e2603958744f8d28fd208db5ad58180a33470b8d7fb17644a') programs
WHERE legal_name='Pennsylvania Department of Revenue' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_jurisdiction_authorities existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=programs.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.scope='statewide' AND existing.status='recorded'
  );

INSERT INTO platform_agency_jurisdiction_authorities (
  authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'unemployment-insurance', 'pa', 'statewide', '2026-12-08', NULL, NULL,
  'https://www.pa.gov/agencies/dli/programs-services/unemployment',
  'Unemployment, Frequently Asked Questions',
  'In Pennsylvania, most employment is covered by the UC program.',
  '2f5c39fb30cdb982067a6ff225e67d39a558d4e6b05afaca033d312c371b23fb',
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
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', '2026-12-08', NULL, NULL,
  source_url, citation, quote, quote_sha256, 'recorded',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'oversight_authority' AS role, 'tanf' AS program_code,
  'https://www.pa.gov/agencies/dhs/departments-offices' AS source_url,
  'Departments & Offices, Additional OIM Resources' AS citation,
  'The Office of Income Maintenance is responsible for the oversight of the: Temporary Assistance for Needy Families cash assistance program, also referred to as TANF,' AS quote,
  '0ae7a7509137ca40bb890f6547be6c53ff6822da3a296231db6dcb912907cede' AS quote_sha256
  UNION ALL SELECT 'oversight_authority','snap','https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, Additional OIM Resources',
  'The Office of Income Maintenance is responsible for the oversight of the: Supplemental Nutrition Assistance Program, known as SNAP,',
  'cfd9dbd87f1f1b0ccc002ada853a45ebebd1e4803543e05e32b6e5cd27c72ec6'
  UNION ALL SELECT 'oversight_authority','liheap','https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, Additional OIM Resources',
  'The Office of Income Maintenance is responsible for the oversight of the: Home heating assistance, known as the LIHEAP program,',
  '6f2527604bb85d341a3128efd4d758d0be9416aa470dfd321163aa1905368fdf'
  UNION ALL SELECT 'program_administrator','medicaid','https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, Additional OMAP Resources',
  'The Office of Medical Assistance Programs (OMAP) administers Pennsylvania''s Medicaid program, which is the joint state and federal Medical Assistance program that provides coverage for health care for eligible Pennsylvania residents.',
  '8dfc871907efd80b61c147ce5100fd4a6620e4925ac210deaae5e604254601bf'
  UNION ALL SELECT 'oversight_authority','child-welfare','https://www.pa.gov/agencies/dhs/departments-offices',
  'Departments & Offices, Child Welfare',
  'Pennsylvania''s child welfare system is county-administered and state-supervised.',
  '57a11baa14afd2a56edd9be64d30b34de4f43f5e9306790e200074a3ae0804cf'
  UNION ALL SELECT 'application_processor','summer-ebt','https://www.pa.gov/agencies/dhs/resources/summer-ebt',
  'Summer EBT, SUN Bucks application',
  'To apply for SUN Bucks, households will need to complete a SUN Bucks application through DHS.',
  '16ded2a5bd2d460f853c628cf2474e48609503befc67d2d7a3b2f6f167f83ef3'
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
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', '2026-12-08', effective_from, NULL,
  source_url, citation, quote, quote_sha256, 'recorded',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'state_agency' AS role, 'wic' AS program_code, '2025-06-23' AS effective_from,
  'https://wic.health.pa.gov/pawic/documents/PoliciesAndProcedures/3.06%20Program%20Eligibility.pdf' AS source_url,
  'Pennsylvania WIC Policy Manual, 3.06 Program Eligibility, policy header' AS citation,
  'PENNSYLVANIA DEPARTMENT OF HEALTH Policy Number: 3.06 WIC State Agency USDA Approval Date: April 24, 2025 State Effective Date: June 23, 2025.' AS quote,
  '8b87f6cd0d892c252b3a8883e21eedc9f9dfa43a26bd4df892b0346b20335856' AS quote_sha256
  UNION ALL SELECT 'application_processor','spbp',NULL,
  'https://www.pa.gov/agencies/health/diseases-conditions/infectious-disease/hiv/special-pharmaceutical-benefits',
  'Special Pharmaceutical Benefits, paper application instructions',
  'A person may return a completed paper application to the Department of Health, Special Pharmaceutical Benefits Program.',
  '3741966c12c8db288001de6b81d361e7c497f96c1c79190f27f6a589f38eebf8'
  UNION ALL SELECT 'application_processor','crdp',NULL,
  'https://www.pa.gov/agencies/health/diseases-conditions/chronic-disease/chronic-renal-disease',
  'Chronic Renal Disease, enrollment application',
  'Then print the application, complete by hand and return your application and required documents to: Pennsylvania Department of Health Eligibility Unit.',
  '0c42917e0503c3ef7f5088b119d5f4e294a3433d992c06be270ee5b208845ef9'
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
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', '2026-12-08', NULL, NULL,
  source_url, citation, quote, quote_sha256, 'recorded',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'oversight_authority' AS role, 'pace' AS program_code,
  'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/aging-programs-and-services/pace/pace%20provider%20guide%202025.pdf' AS source_url,
  'PACE Provider Guide 2025, Background' AS citation,
  'Financed with Pennsylvania state lottery funds, PACE Program daily operations are administered by Prime Therapeutics State Government Solutions LLC, following the guidelines of and reporting to the Pennsylvania Department of Aging (PDA).' AS quote,
  '4044cfbd8c83730fa4e867adae7990cedeb0836a56cb3d55d7cb655da992bff6' AS quote_sha256
  UNION ALL SELECT 'state_agency','pa-medi',
  'https://www.pa.gov/services/aging/request-help-understanding---enrolling-in-medicare-and-filing-ap',
  'Get Local Help with Medicare',
  'PA MEDI is a statewide service operated by the Pennsylvania Department of Aging and is the known and trusted local resource for Medicare help.',
  'a030df73904a09451b15a4c8cca158916e4f9b156ee5a12dda54056ed2af3aae'
  UNION ALL SELECT 'program_administrator','pace-clearinghouse',
  'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/aging-programs-and-services/pace/pace%20provider%20guide%202025.pdf',
  'PACE Provider Guide 2025, The Clearinghouse',
  'The Clearinghouse, administered by the Department of Aging, is available to Pennsylvania residents who are ineligible for other pharmaceutical assistance programs including PACE and PACENET.',
  'f0a110fcc82db7b652d75240f6db928631744100f72d001f22d41a77d6caaa73'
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
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, role, program_code, 'pa', '2026-12-08', NULL, NULL,
  source_url, citation, quote, quote_sha256, 'recorded',
  'system:database-seed', '2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'application_processor' AS role, 'tax-pa40' AS program_code,
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax' AS source_url,
  'Personal Income Tax, Filing a PA-40 Personal Income Tax Return' AS citation,
  'Pennsylvanians have the option to submit PA Personal Income Tax returns online with the Department of Revenue''s myPATH system.' AS quote,
  '6e05639ef12df1732b3cb7e2375fba7f6efdfee7b4bdaa0145b3bf565ed493cb' AS quote_sha256
  UNION ALL SELECT 'program_administrator','wptc',
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/working-pennsylvanians-tax-credit',
  'Working Pennsylvanians Tax Credit, how to claim',
  'The Department of Revenue will automatically calculate your WPTC and apply it to reduce your PA taxes or increase your refund.',
  '1b191cb696722ecdb330293a99d4a13890d29e632bbad8d72155893de41f916f'
  UNION ALL SELECT 'application_processor','tax-forgiveness',
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/tax-forgiveness',
  'Tax Forgiveness, how to receive Tax Forgiveness',
  'To receive Tax Forgiveness, you must file a PA income tax return and complete PA Schedule SP.',
  'e31c0aae588bcdb1ecda8e1e45dd25ba8b7ef85bed62d6cc127c67d400658c9a'
  UNION ALL SELECT 'application_processor','child-dependent-care-credit',
  'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/personal-income-tax/child-and-dependent-care-credit',
  'Child and Dependent Care Credit, how to apply',
  'One easy way to file your PA-40 and the Schedule DC is to use myPATH, the Department of Revenue''s free online filing system.',
  '123fb3bd0cdca317802ccec885b6c13f4f5be5ecbb9073bdee3282bc6d480779'
  UNION ALL SELECT 'program_administrator','ptrr',
  'https://www.pa.gov/agencies/revenue/newsroom/reminder--deadline-for-expanded-property-tax-rent-rebate-program-is-december-31',
  'Property Tax/Rent Rebate Program, administration',
  'DOR, which administers the PTRR program, is working to make sure as many people as possible benefit from the program''s expansion.',
  'ddf0993d13db8df88726ef8785f4051560e24a0f7b63ab5d7e428bd32172b8bc'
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
  source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, 'application_processor', 'unemployment-insurance', 'pa',
  '2026-12-08', NULL, NULL,
  'https://www.pa.gov/services/dli/apply-for-unemployment-compensation-benefits',
  'Apply for Unemployment Compensation Benefits, Eligibility',
  'Eligibility is determined by L&I after you apply — based on your earnings, employment history, and separation from work.',
  '9e10dc8acd7c386fdf87aced6e858f9ef7b62b2aa32d03f88c9c77ccaae3cf5a',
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

INSERT INTO platform_agency_scope_reviews (
  review_id,agency_id,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,reason,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', '2026-12-08', NULL, NULL,
  source_url,citation,quote,reason,'unresolved','system:database-seed','2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'chip' AS program_code,
  'https://www.pa.gov/agencies/dhs/programs-services/families-children' AS source_url,
  'Families & Children, CHIP' AS citation,
  'The Children''s Health Insurance Program (CHIP) is Pennsylvania''s program to provide health coverage to uninsured children and teens who are not eligible for or enrolled in Medicaid.' AS quote,
  'This page describes CHIP but does not state the Department of Human Services'' specific administrative role.' AS reason
  UNION ALL SELECT 'child-care-assistance-ccdf',
  'https://www.pa.gov/agencies/dhs/resources/early-learning-child-care/child-care-works',
  'Child Care Works, Overview',
  'The state and federal governments fund this program, which is managed by the Early Learning Resource Center (ELRC) located in your county.',
  'This source identifies local ELRC management and state/federal funding, but does not establish the state department''s specific role.'
) unresolved
WHERE legal_name='Pennsylvania Department of Human Services' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_scope_reviews existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=unresolved.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.status='unresolved'
  );

INSERT INTO platform_agency_scope_reviews (
  review_id,agency_id,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
  source_url,citation,source_quote,reason,status,created_by,created_at
)
SELECT lower(hex(randomblob(16))), agency_id, program_code, 'pa', '2026-12-08', NULL, NULL,
  source_url,citation,quote,reason,'unresolved','system:database-seed','2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'options' AS program_code,
  'https://www.pa.gov/services/aging/apply-for-options-program' AS source_url,
  'Apply for the OPTIONS Program' AS citation,
  'The OPTIONS program provides assistance to Pennsylvania residents, age 60 and older who would like to stay in their home.' AS quote,
  'The source describes assistance and local Area Agency on Aging services but does not establish the Department of Aging''s statewide role.' AS reason
  UNION ALL SELECT 'caregiver-support',
  'https://www.pa.gov/agencies/aging/aging-programs-and-services/caregiver-support-program',
  'Caregiver Support Program, administration',
  'The program is administered by your local Area Agency on Aging.',
  'The cited source names local administration but does not establish the Department of Aging''s statewide role.'
  UNION ALL SELECT 'pacenet',
  'https://www.pa.gov/content/dam/copapwp-pagov/en/aging/documents/aging-programs-and-services/pace/pace%20provider%20guide%202025.pdf',
  'PACE Provider Guide 2025, Background',
  'Financed with Pennsylvania state lottery funds, PACE Program daily operations are administered by Prime Therapeutics State Government Solutions LLC, following the guidelines of and reporting to the Pennsylvania Department of Aging (PDA).',
  'The cited operational passage names the contractor and Department oversight for PACE, but does not explicitly assign that role to PACENET.'
) unresolved
WHERE legal_name='Pennsylvania Department of Aging' COLLATE NOCASE
  AND NOT EXISTS (
    SELECT 1 FROM platform_agency_scope_reviews existing
    WHERE existing.agency_id=platform_agency_registry.agency_id
      AND existing.program_code=unresolved.program_code COLLATE NOCASE
      AND existing.jurisdiction_code='pa' COLLATE NOCASE AND existing.status='unresolved'
  );

INSERT INTO platform_agency_services (
  service_id,agency_id,service_key,service_name,service_kind,status,created_by,created_at,updated_by,updated_at
)
SELECT lower(hex(randomblob(16))), agency_id, service_key, service_name, 'local_registry_service', 'configured',
  'system:database-seed','2026-12-08T00:00:00.000Z','system:database-seed','2026-12-08T00:00:00.000Z'
FROM platform_agency_registry
CROSS JOIN (SELECT 'pa-dhs' AS service_key, 'Pennsylvania Department of Human Services service' AS service_name
  UNION ALL SELECT 'pa-health','Pennsylvania Department of Health service'
  UNION ALL SELECT 'pa-aging','Pennsylvania Department of Aging service'
  UNION ALL SELECT 'pa-revenue','Pennsylvania Department of Revenue service'
  UNION ALL SELECT 'pa-labor-industry','Pennsylvania Department of Labor & Industry service') services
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
