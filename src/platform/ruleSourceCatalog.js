import { createHash } from 'node:crypto';

const repositorySnapshots = [
  {
    name: 'income-verification-screens',
    branch: 'workspace',
    commit: '8daeadaa833c0a7acdc08ec202279e396814c2c1',
    sourceKind: 'workspace',
    snapshotDate: '2026-11-13',
    treeEntries: null,
  },
  {
    name: 'jawnarch',
    branch: 'main',
    commit: 'a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 5989,
  },
  {
    name: 'JAWNmono1',
    branch: 'main',
    commit: '09aaa591140bddbbc02ff50018860e80388f34c4',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 5377,
  },
  {
    name: 'qc_platform',
    branch: 'main',
    commit: 'd605b31cdedf801409908c7721b84c933fe98e2f',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 1409,
  },
  {
    name: 'qc_platform_ag',
    branch: 'main',
    commit: 'd0a01ca6428f3ca7a58c10522eaadb9bafc7e336',
    sourceKind: 'github',
    snapshotDate: '2026-11-13',
    treeEntries: 1,
  },
  {
    name: 'apsllccode',
    branch: 'main',
    commit: 'dd3945552803a75fe40cf892d6b7420f00cb04c2',
    sourceKind: 'github',
    snapshotDate: '2026-11-13',
    treeEntries: 740,
  },
  {
    name: 'ogqc1',
    branch: 'main',
    commit: 'a34c03c635994bfea9819d8865ae0508f0827074',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 178,
  },
  {
    name: 'og2',
    branch: 'main',
    commit: '584310cb36bb774e987e2658d8c7f95f871de42f',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 23,
  },
    {
      name: 'Google Drive',
      branch: 'Drive',
      commit: 'metadata-index-2026-11-12',
      sourceKind: 'google_drive',
      snapshotDate: '2026-11-12',
      treeEntries: null,
    },
  {
    name: 'tax-and-benefits-jawn',
    branch: 'main',
    commit: '5019bdec',
    sourceKind: 'github',
    snapshotDate: '2026-12-29',
    treeEntries: null,
  },
  {
    name: 'rules-jawn',
    branch: 'main',
    commit: '11c2102cda53992f053ae8d98537f4e0dec84ae5',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
  {
    name: 'vita-tax-preparation',
    branch: 'main',
    commit: '798458a7e64dcbabfeca13a6e61aed3552a28aa1',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
  {
    name: 'partner-change-reporting',
    branch: 'main',
    commit: '08feaa027f8d634fbf2de03122be5a6d114c0127',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
  {
    name: 'qc_platform',
    branch: 'main',
    commit: '872d2b6ba040ef84c3da95654a889be27b3722eb',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
  {
    name: 'tax-benefits-policy-system',
    branch: 'main',
    commit: '8721c6805d05ab9b150bf955f440341b3f4330f0',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
  {
    name: 'tax-roundtable-companion-site',
    branch: 'main',
    commit: '8e1c75200c97403c4817fd6a3e3de104c5fa9202',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
  {
    name: 'apsllccode',
    branch: 'main',
    commit: '60e0efcd0133858fcf6e4ad087b15c1e5259847f',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
  {
    name: 'graham-oneill-website',
    branch: 'main',
    commit: 'cba300cb253e2f050a467073fb6247a6ec3eb4c5',
    sourceKind: 'github',
    snapshotDate: '2026-12-28',
    treeEntries: null,
  },
];

const candidate = (repository, id, title, category, programs, jurisdictionScope, paths, notes) => {
  const snapshot = repositorySnapshots.find((entry) => entry.name === repository);
  return {
    id: `${repository}:${id}`,
    repository,
    branch: snapshot.branch,
    commit: snapshot.commit,
    title,
    category,
    programs,
    jurisdictionScope,
    paths,
    notes,
  };
};

const candidateAt = (repository, commit, id, title, category, programs, jurisdictionScope, paths, notes) => {
  const snapshot = repositorySnapshots.find((entry) => entry.name === repository && entry.commit === commit);
  return {
    id: `${repository}:${id}`,
    repository,
    branch: snapshot.branch,
    commit: snapshot.commit,
    title,
    category,
    programs,
    jurisdictionScope,
    paths,
    notes,
  };
};

export const RULE_SOURCE_REPOSITORIES = Object.freeze(repositorySnapshots);

const driveArtifact = (
  fileId,
  name,
  mimeType,
  modifiedAt,
  title,
  category,
  programs,
  jurisdictionScope,
  notes,
) => {
  const url = mimeType.includes('google-apps.spreadsheet')
    || mimeType.includes('spreadsheetml')
    ? `https://docs.google.com/spreadsheets/d/${fileId}/edit`
    : mimeType.includes('google-apps.document')
      ? `https://docs.google.com/document/d/${fileId}/edit`
      : `https://drive.google.com/file/d/${fileId}/view`;
  return {
    id: `drive:${fileId}`,
    repository: 'Google Drive',
    branch: 'Drive',
    commit: modifiedAt,
    title,
    category,
    programs,
    jurisdictionScope,
    notes,
    paths: [{
      path: name,
      url,
      location: 'google_drive',
      fileId,
      mimeType,
      modifiedAt,
    }],
  };
};

// These are existing portfolio source registers and evidence artifacts found in
// Drive. We index their metadata and links only; the contents are not policy
// activation, legal verification, or applicant/case data.
const DRIVE_SOURCE_CATALOG = Object.freeze([
  driveArtifact('1kZb1Qdvgop7TrplNrd5sgCNE5PlJgU50lFIpJdD2i04', 'CANONICAL_26-08-04_source_register', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:20:41.828Z', 'Canonical source register (current Drive copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Exported sheet has 11 rows and explicit citation, authority-level, date, and cross-reference fields. Internal evidence only; its rows and citations still require independent review.'),
  driveArtifact('1vwJGHZ2mDenqBsfPjP2KmpZsDLW4hwTqfRrhbqcPKmQ', 'CANONICAL_26-08-04_source_register_v2', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:20:35.312Z', 'Canonical source register, version 2', 'source_register', ['MULTI'], 'Portfolio source research', 'Separate source-register version retained; not silently merged with other copies.'),
  driveArtifact('1pukxlU-HH3FrHvB0-q-dzM5sZlJ0iB2UZicTO-eHckY', 'CANONICAL_26-08-04_source_register_v4.md', 'application/vnd.google-apps.document', '2026-08-10T01:05:12.269Z', 'Canonical source register, version 4', 'source_register', ['MULTI'], 'Portfolio source research', 'Separate source-register version retained; not silently merged with other copies.'),
  driveArtifact('1rz2ccMQmbDo67HbCEi2TEFEqnv8l_Ab8v1gqxLAKzMI', 'CANONICAL_26-08-04_source_register', 'application/vnd.google-apps.spreadsheet', '2026-08-10T01:05:12.256Z', 'Canonical source register (earlier Drive copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Earlier duplicate copy retained for reconciliation; no equivalence or completeness claim.'),
  driveArtifact('12K95wq7pKcN9KV-0kihdpdnrPcKCzsPRggK6PJQ5un0', 'source_register.md', 'application/vnd.google-apps.document', '2026-08-22T19:20:31.264Z', 'Source register narrative', 'source_register', ['MULTI'], 'Portfolio source research', 'Existing narrative register; index only and not an authority in itself.'),
  driveArtifact('1xrCHXfEmr5r-xJkkO_6zGmkm0tjlw1FaVF1NPBbugQ4', 'source_register', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:20:31.260Z', 'Source register workbook', 'source_register', ['MULTI'], 'Portfolio source research', 'Existing workbook register; kept separate from other register copies.'),
  driveArtifact('1fkfI_pBQbw6hVGoTmlgshNaiwgUpiKF1', 'source_register.json', 'application/json', '2026-08-10T01:05:07.039Z', 'Source register data export', 'source_register', ['MULTI'], 'Portfolio source research', 'Structured source-register export; indexed as an artifact, not promoted as verified authority.'),
  driveArtifact('17sDA0bg3kpdatojezcA_76uZEZjIdtNF', 'master_source_register.csv', 'text/comma-separated-values', '2026-08-10T23:12:28.014Z', 'Master source register export', 'source_register', ['MULTI'], 'Portfolio source research', 'Export has 11 rows with status, source-file count, and resolution fields; duplicates and conflicts require reconciliation.'),
  driveArtifact('1IM40xdUM9iwXpwKTnmbI025PNrJkLFStG2nzHA16FBI', 'CANONICAL_26-08-04_source_register', 'application/vnd.google-apps.spreadsheet', '2026-08-05T21:25:03.929Z', 'Canonical source register (earlier copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Earlier copy retained for reconciliation; no equivalence or completeness claim.'),
  driveArtifact('1wSXE6y4VCmFfFvepU-MSywJwrAOUwaifNrP9mi_xi2U', 'source_register.md', 'application/vnd.google-apps.document', '2026-08-05T21:25:09.820Z', 'Source register narrative (earlier copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Earlier narrative copy retained for reconciliation.'),
  driveArtifact('1xaWYwF9wZ4WXUbMCEmF2WIH_BYcsu9tHj7V0gjDy3Lc', 'source_register', 'application/vnd.google-apps.spreadsheet', '2026-08-05T21:25:09.443Z', 'Source register workbook (earlier copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Earlier workbook copy retained for reconciliation.'),
  driveArtifact('1HWLl_R3g3V2T6gB_JZ4fjTam36YR5QZN', 'master_jurisdiction_register.csv', 'text/comma-separated-values', '2026-08-10T23:12:28.114Z', 'Master jurisdiction register', 'jurisdiction_register', ['MULTI'], 'U.S. jurisdictions and local overlays', 'Export has 55 jurisdiction rows and coverage/admin/source fields; row coverage does not establish that each policy is verified.'),
  driveArtifact('136W184jQr86VusMwG9eQYZGOcfNpPefR', 'jurisdiction_register.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-10-30T02:59:11.956Z', 'Jurisdiction register workbook', 'jurisdiction_register', ['MULTI'], 'U.S. jurisdictions and local overlays', 'Existing jurisdiction register copy; indexed without treating it as a complete or current authority set.'),
  driveArtifact('17LZ-iQ8Vt_gG14WniuM3Et9j9YtdrAlO', 'jurisdiction_program_register.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-10-30T02:59:11.485Z', 'Jurisdiction and program register', 'jurisdiction_register', ['MULTI'], 'U.S. jurisdictions and local overlays', 'Existing program-by-jurisdiction inventory; not evidence of verified coverage.'),
  driveArtifact('1rM-K73UYGTXMIV2SFETi1F463K4t26a6', 'jurisdiction_program_register.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-10-30T02:59:06.405Z', 'Jurisdiction and program register (separate copy)', 'jurisdiction_register', ['MULTI'], 'U.S. jurisdictions and local overlays', 'Separate file copy retained for reconciliation; not silently deduplicated.'),
  driveArtifact('1qCWQLFmDNjiYzPidgWEtAsUlUYi1AuYE', 'jawn_ALL_program_jurisdiction_matrix.csv', 'text/comma-separated-values', '2026-09-09T15:07:26.466Z', 'Program-by-jurisdiction matrix', 'program_jurisdiction_matrix', ['MULTI'], 'U.S. states, territories, and selected localities', 'Export has 643 program/jurisdiction rows across 35 programs and 61 jurisdiction labels, with axiom/citation/parameter/engine-depth counts; counts are not verification.'),
  driveArtifact('18ob9ODB4Dtcc5fYQiUVnwxEXDRd_dTpG', 'jawn_ALL_program_jurisdiction_matrix.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-09-09T15:07:22.785Z', 'Program-by-jurisdiction matrix workbook', 'program_jurisdiction_matrix', ['MULTI'], 'U.S. states, territories, and selected localities', 'Workbook companion to the matrix; coverage labels require review.'),
  driveArtifact('1c6WuUfdcXbGOCf_rPZ4Xz5n_EPuomuhp', 'jawn_ALL_snap_policy_registry_57.csv', 'text/comma-separated-values', '2026-09-05T19:44:08.383Z', 'SNAP policy registry, 57-jurisdiction export', 'policy_register', ['SNAP'], 'State, district, and territory candidates', 'Export has 57 jurisdiction rows with manual, agency, and administration fields; values and citations are candidates until checked against controlling primary sources.'),
  driveArtifact('1V956uGTMu0OsLr6EMbCNqTs4jVU9vGHI', 'jawn_ALL_snap_policy_registry_57-1.csv', 'text/comma-separated-values', '2026-09-05T19:44:12.614Z', 'SNAP policy registry, alternate export', 'policy_register', ['SNAP'], 'State, district, and territory candidates', 'Separate export retained for conflict/version review; not treated as an approved rule package.'),
  driveArtifact('1gg_rIuC9XUQ_Z4j_NTsHyTo0qq7njptj', 'axioms.csv', 'text/comma-separated-values', '2026-10-30T02:59:42.496Z', 'Axiom source-path inventory', 'axiom_inventory', ['MULTI'], 'Portfolio code and policy source families', 'Inventory maps 143 listed axiom IDs to source paths and program/jurisdiction labels; it does not contain proof of legal validity or activation.'),
  driveArtifact('18Ut4IhMLIt-ur6qLhleTvpGBzQytDLE0zsHpOouyzjg', 'JAWN_MERGED_axioms_single_source', 'application/vnd.google-apps.spreadsheet', '2026-09-10T16:02:53.105Z', 'Merged axiom source workbook', 'axiom_inventory', ['MULTI'], 'Portfolio code and policy source families', 'Existing axiom consolidation workbook; preserve original record provenance and conflicts during any future normalization.'),
  driveArtifact('1CitvqzkvhFpGMdEb7AUz-A4K_-dcdJcs', 'jawnarch-jurisdiction-code-files.tsv', 'text/tab-separated-values', '2026-10-30T02:59:28.779Z', 'JAWNarch jurisdiction-code file index', 'code_inventory', ['MULTI'], 'JAWNarch repository, not this application', 'Repository path/code scan inventory; broad substring matches are not proof of jurisdiction support.'),
  driveArtifact('1lH0aXOwHta1eTJvcgYuZIHIE1Z5fAe7m', 'SNAP_Medicaid_Master_Register - Legal Authorities.csv', 'text/csv', '2026-10-07T19:18:27.330Z', 'SNAP and Medicaid legal-authority register export', 'authority_register', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Export has 191 authority rows. The seed manifest reports roughly 70% inherited TIER-C rows not independently checked; preserve each original tier, citation, and conflict, and do not upgrade verification on import.'),
  driveArtifact('1TfAcsoubCPAGb_ZIqV41S8C361oWxEnjVg2wpUftpFM', 'SNAP_Medicaid_Master_Register - Legal Authorities', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:19:57.927Z', 'SNAP and Medicaid legal-authority register workbook', 'authority_register', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Separate workbook version retained; inherited verification status is not independent verification.'),
  driveArtifact('1ctycVO2qOUwC2RQeWGsMbEljpuQWEMsB', 'SNAP_Medicaid_Master_Register.pdf', 'application/pdf', '2026-10-15T04:13:11.786Z', 'SNAP and Medicaid master register PDF', 'authority_register', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Reference copy indexed; PDF text/visual contents were not imported into this registry.'),
  driveArtifact('1tPOQmbbYbItykIP6y2Jjkb4jxrq9RB1xA6ySE0XfFns', 'SNAP_Medicaid_Master_Register', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:20:01.446Z', 'SNAP and Medicaid master register workbook', 'authority_register', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Existing master workbook; separate authority and fact records before any future ingestion.'),
  driveArtifact('14GPAYMCnIUz6O_qH-dE26yBLa2ptiBWe', 'DRAFT_26-08-11_v5_authority_and_fact_register_seed_manifest.md', 'text/markdown', '2026-10-07T19:18:15.068Z', 'V5 authority and fact register seed manifest', 'register_integration_plan', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Draft manifest explicitly requires preserving duplicates, inherited verification tiers, source-project provenance, and facts separately from authorities.'),
  driveArtifact('1j1Pmub_cCtbwaj-LKG2BQqfFc3h6yVkfTRYRuGhE-50', 'DRAFT_26-08-11_v5_authority_and_fact_register_seed_manifest', 'application/vnd.google-apps.document', '2026-08-22T19:20:41.619Z', 'V5 authority and fact register seed manifest (document copy)', 'register_integration_plan', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Separate document version retained; preserve draft status and inherited caveats.'),
  driveArtifact('1UUNAmARa5VbybRSrpIa8Ri4bn0HdQjAv', 'DRAFT_26-08-11_v5_authority_register_tracking_workbook.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-10-07T19:18:02.804Z', 'V5 authority-register tracking workbook', 'register_workbook', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Tracking workbook metadata only; its validation and records have not been independently rechecked here.'),
  driveArtifact('116plY-_R54CyDbnDm2oofgtNgcdXRDq0g7IyhpvAA9g', 'DRAFT_26-08-11_v5_authority_register_tracking_workbook', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:20:41.706Z', 'V5 authority-register tracking workbook (Google Sheet copy)', 'register_workbook', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Separate workbook copy retained for reconciliation.'),
  driveArtifact('10cuEnP7Zxzof6kIBdBadjdMxygparzUS', 'authority_and_citation_register_integration_plan.md', 'text/markdown', '2026-10-07T19:17:59.948Z', 'Authority and citation register integration plan', 'register_integration_plan', ['SNAP', 'MEDICAID', 'CHIP', 'MULTI'], 'Federal baseline and jurisdictional authorities', 'Plan calls for distinct authority, fact, workflow, trace, rules, and QC records; implementation claims still require code-level evidence.'),
  driveArtifact('1PBvMBDBhUPTezljtt923CRYyjTxlDDMhOpfRo7Bynqk', 'authority_and_citation_register_integration_plan', 'application/vnd.google-apps.document', '2026-08-22T19:20:41.860Z', 'Authority and citation register integration plan (document copy)', 'register_integration_plan', ['SNAP', 'MEDICAID', 'CHIP', 'MULTI'], 'Federal baseline and jurisdictional authorities', 'Separate Google Docs copy retained for reconciliation.'),
  driveArtifact('1yy9Mdb2wLlPxtsZDW21JpyF5_3iit6eT', 'snap_275_12_exemptions_assets.md', 'text/markdown', '2026-10-30T02:59:06.645Z', 'SNAP exemption and asset-rule research notes', 'policy_research', ['SNAP'], 'Federal and selected jurisdictional policy', 'Research notes include citations and explicit verification caveats; verify each provision and effective date before use.'),
  driveArtifact('17XKixB2T3dXohdsFUXWccokKq6QzSezq', 'State SNAP rule sources 2026-1.md', 'text/markdown', '2026-10-15T04:14:52.812Z', 'State SNAP rule-source review notes', 'policy_research', ['SNAP'], 'Selected state rules', 'Research file itself flags draft, stale, and unverified rule candidates; none are activated by this catalog.'),
  driveArtifact('18U799545i78_TJ_B8gBT0emTQ39jgoZK', 'SNAP_QC_Handbook310_Requirements_Matrix.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-10-30T02:59:19.258Z', 'SNAP QC Handbook 310 requirements matrix', 'requirements_matrix', ['SNAP'], 'Federal QC requirements with jurisdictional workflow context', 'Reference matrix; official handbook provisions and each implementation mapping still need primary-source verification.'),
  driveArtifact('1qLTB1z260BVz9CHaZFatwyixZrFUSn5b', 'conformalScopeConformance.registry.json', 'application/json', '2026-10-07T19:17:13.282Z', 'Conformal scope conformance registry', 'formal_evidence', ['MULTI'], 'JAWN IEE candidate scopes', 'Registry states no supported scopes because complete jurisdiction/program/effective-period evidence and calibration are not established; donor artifact, not this app runtime.'),
  driveArtifact('1GfbMCfnRuQVDbtttZcfN_eg0Mz2HRRIo', 'verification-evidence.json', 'application/json', '2026-10-07T19:16:06.123Z', 'JAWN verification evidence summary', 'formal_evidence', ['SNAP', 'MEDICAID', 'TANF', 'VITA'], 'Separate donor implementation', 'Stored test-summary claims are not independently reproduced in this app; retain as historical evidence, not a certification.'),
  driveArtifact('1KX6jX4liMQLINvd2NhYQTWlOaJaG2f45', 'intake-registry-15-items.zip', 'application/zip', '2026-10-30T02:59:14.721Z', 'JAWN project intake archive and file registry', 'workspace_intake_archive', ['MULTI'], 'Separate JAWN project and its application artifacts', 'Inspected archive: its registry lists 134 files in 8 batches and 77 missing internal modules; it also contains a 466,239-path project map. This is a donor inventory, not code already in this app.'),
  driveArtifact('19i7wGlsYxSq0n-s9_-vuye6khT17fEjY', 'Portfolio software design and verification — 2026-11-12.md', 'text/markdown', '2026-11-12T16:54:57.689Z', 'Portfolio software design and verification — 2026-11-12', 'portfolio_inventory', ['MULTI'], 'Cross-project software and document evidence', 'Points to the existing capability atlas and pinned-source review in apsllccode. The review is bounded, does not claim account-wide coverage, and distinguishes source evidence from verified runtime capability.'),
  driveArtifact('1ohoYPcUhbx5sphm5B1kIVKvAEhKTxWlB', 'JAWN Private Inventories.zip', 'application/zip', '2026-11-12T11:54:38.259Z', 'JAWN Private Inventories — 2026-11-12', 'portfolio_inventory', ['MULTI'], 'Google Drive metadata and project inventories', 'Existing archive contains Drive indexes and summaries. Prior findings describe capped or incomplete listings; this turn reused those findings and did not repeat a bulk archive-body review. Inventory presence is not policy verification.'),
  driveArtifact('1LvNl-1lIKXFtpIfH-zf2TWP_RoNRSsdl', 'reconciliation-evidence-20260805T183541Z.zip', 'application/zip', '2026-10-15T04:14:01.975Z', 'JAWN reconciliation evidence archive', 'reconciliation_archive', ['MULTI'], 'Separate JAWN repositories and project artifacts', 'Archive discovered by Drive metadata search; contents have not yet been enumerated or validated.'),
  driveArtifact('1mhzQiiQRq0BBiBYQvSgOhvyu__5_OUos', 'CANONICAL_26-08-04_source_register.json', 'application/json', '2026-08-10T01:05:06.973Z', 'Canonical source register JSON export', 'source_register', ['MULTI'], 'Portfolio source research', 'Separate JSON export retained beside the spreadsheet and document versions; not assumed byte-equivalent.'),
  driveArtifact('18SvUzIOAcu4PTxaYgnyF6w8SRocC1f_Z', 'CANONICAL_26-08-04_source_register_v2.json', 'application/json', '2026-08-10T01:05:06.936Z', 'Canonical source register v2 JSON export', 'source_register', ['MULTI'], 'Portfolio source research', 'Separate JSON version retained for reconciliation; not assumed byte-equivalent.'),
  driveArtifact('1Dk6GEz3fBP2dbTgLJbEzKA7EvqTDrLzihhBYGchWwTE', 'CANONICAL_26-08-04_source_register_v2', 'application/vnd.google-apps.spreadsheet', '2026-08-05T21:25:06.686Z', 'Canonical source register v2 (earlier copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Earlier separate spreadsheet copy retained; not silently merged.'),
  driveArtifact('1DiI1Da2IllNnlojCAwsX8hIT9SHLIKi5dQ8mz1v_2w8', 'CANONICAL_26-08-04_source_register_v4.md', 'application/vnd.google-apps.document', '2026-08-05T21:25:06.803Z', 'Canonical source register v4 (earlier copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Earlier separate document copy retained; version differences have not been reconciled.'),
  driveArtifact('1uHS0RS_0yxlWTgf1-6dW03cbBMx8amJ0tXgLTvg5Z7c', 'source_register (1).md', 'application/vnd.google-apps.document', '2026-08-10T01:05:15.799Z', 'Source register narrative (separate copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Separate document copy retained; not assumed equivalent to the canonical register.'),
  driveArtifact('1HyvCTSm54mkswflQIgM-Ep2anqQjbLaYVjWYtl5vbR8', 'source_register', 'application/vnd.google-apps.spreadsheet', '2026-08-10T01:05:15.498Z', 'Source register workbook (separate copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Separate spreadsheet copy retained for source reconciliation.'),
  driveArtifact('1R3knBuj--Mhdswl_OVgdy3xdLMpP98AX', 'source_register.json', 'application/json', '2026-08-05T17:52:54.000Z', 'Source register JSON (earlier copy)', 'source_register', ['MULTI'], 'Portfolio source research', 'Earlier JSON copy retained; not assumed byte-equivalent to later exports.'),
  driveArtifact('1lFRuS-hb4A-GVv3u0oACEyyZxRhEoyTB', 'master_jurisdiction_register-2.csv', 'text/comma-separated-values', '2026-08-10T23:12:29.831Z', 'Master jurisdiction register, copy 2', 'jurisdiction_register', ['MULTI'], 'U.S. jurisdictions and local overlays', 'Separate CSV copy retained; do not silently collapse jurisdiction conflicts.'),
  driveArtifact('1SQxShfBoBQthVT_C_PVp5aMXNyN3BLV1', 'master_jurisdiction_register-1.csv', 'text/comma-separated-values', '2026-08-10T23:12:29.634Z', 'Master jurisdiction register, copy 1', 'jurisdiction_register', ['MULTI'], 'U.S. jurisdictions and local overlays', 'Separate CSV copy retained; not assumed equal to the other register versions.'),
  driveArtifact('1UPXwi6h2LNirr7n6cFp0gNpHca7uSCGt', 'jawn_ALL_program_jurisdiction_matrix.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-09-05T18:56:23.625Z', 'Program-by-jurisdiction matrix workbook (earlier copy)', 'program_jurisdiction_matrix', ['MULTI'], 'U.S. states, territories, and selected localities', 'Earlier workbook copy retained; data differences have not been reconciled.'),
  driveArtifact('19fjyof1VLORoUvb8zNnF1oVbTQ5ia6fH', 'jawn_ALL_program_jurisdiction_matrix.csv', 'text/comma-separated-values', '2026-09-05T18:56:20.055Z', 'Program-by-jurisdiction matrix CSV (earlier copy)', 'program_jurisdiction_matrix', ['MULTI'], 'U.S. states, territories, and selected localities', 'Earlier CSV copy retained; data differences have not been reconciled.'),
  driveArtifact('17rwLctfjYEUDKKt2zMThbI5XjISNMdL8fUAA5cNw9jc', 'SNAP_Medicaid_Master_Register (1)', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:20:04.744Z', 'SNAP and Medicaid master register (copy 1)', 'authority_register', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Separate master-register copy retained for reconciliation; inherited verification is not independent verification.'),
  driveArtifact('1eQUYTxQ8RhA5RoMiMDSaKl4HY-cSMqsfmQpJccvunDk', 'SNAP_Medicaid_Master_Register (2)', 'application/vnd.google-apps.spreadsheet', '2026-08-22T19:20:07.872Z', 'SNAP and Medicaid master register (copy 2)', 'authority_register', ['SNAP', 'MEDICAID'], 'Federal baseline and jurisdictional authorities', 'Separate master-register copy retained for reconciliation; inherited verification is not independent verification.'),
  driveArtifact('1NFRQ9EbS1GaQzoTOSrI0_Xh9OYkF1PKB', 'conformalScopeConformance.registry.json', 'application/json', '2026-10-06T22:37:14.816Z', 'Conformal scope conformance registry (earlier copy)', 'formal_evidence', ['MULTI'], 'JAWN IEE candidate scopes', 'Separate earlier registry copy retained; donor artifact, not this app runtime.'),
  driveArtifact('1RTTuS1rnPv7T_I-uryh_y1oQVRq-PqGBz_NImlkXcSI', '00_SSOT_Folder_Index', 'application/vnd.google-apps.document', '2026-12-28T18:36:54.931Z', '00_SSOT_Folder_Index (2026-12-28)', 'ssot_specification', ['MULTI'], 'Portfolio cross-repository SSOT index', 'Metadata index only; points to the December 2026 specification suite without activating policy or certifying compliance.'),
  driveArtifact('1wsa1HwPxOQKliLJZQ3f5sAyGF283q1ZesznKPw-id4g', '00_SSOT_Folder_Index_Working', 'application/vnd.google-apps.document', '2026-12-28T18:37:24.322Z', '00_SSOT_Folder_Index_Working (2026-12-28)', 'ssot_specification', ['MULTI'], 'Working SSOT folder index', 'Working copy of the December 2026 SSOT folder index; metadata only, not an executable rule source.'),
  driveArtifact('1pjsiZilRuM4tcBcMF_PQkkSnUMy2vQkEvrGqvPWr-fM', '02_Neurosymbolic_System_Architecture_and_Live_Baseline_Working', 'application/vnd.google-apps.document', '2026-12-28T18:34:53.423Z', '02_Neurosymbolic_System_Architecture_and_Live_Baseline_Working (2026-12-28)', 'architecture_baseline', ['MULTI'], 'Nine-repository architecture baseline', 'Working architecture baseline indexed by metadata only; verify live code and tests before relying on claims.'),
  driveArtifact('19ScHHmWitddgChavGfmb8UtRVRePX7B7hwcUc1G_vfs', '06_PercepLog_and_QC_Calibration_Specification', 'application/vnd.google-apps.document', '2026-12-28T18:32:47.236Z', '06_PercepLog_and_QC_Calibration_Specification (2026-12-28)', 'technical_specification', ['SNAP', 'MULTI'], 'QC calibration specification', 'Specification metadata only; does not integrate QC runtime or alter eligibility decisions.'),
  driveArtifact('1UYu3CtHC1RyVKaFz6t1E0XenI_5nnVf1kfKjbjEpi9o', '07_Proof_Carrying_MCP_Oracle_Specification', 'application/vnd.google-apps.document', '2026-12-28T18:33:04.490Z', '07_Proof_Carrying_MCP_Oracle_Specification (2026-12-28)', 'technical_specification', ['MULTI'], 'Proof-carrying MCP oracle specification', 'Specification metadata only; requires direct code and primary-source verification before runtime adoption.'),
  driveArtifact('1cdJAXegHymyo_JSVdBaE5mZsp5V6BssA7HYYtZMe2ZY', '08_Statutory_Diff_and_Cliff_Simulator_Specification', 'application/vnd.google-apps.document', '2026-12-28T18:33:17.110Z', '08_Statutory_Diff_and_Cliff_Simulator_Specification (2026-12-28)', 'technical_specification', ['MULTI'], 'Statutory diff and cliff simulator specification', 'Specification metadata only; does not certify statutory accuracy or activate simulator logic.'),
  driveArtifact('1MAeUVzo-37TZ2TXA5eTxe30akXuFQ6QHqS7Q6E0OJ5g', '09_Reference_and_Resource_Catalog', 'application/vnd.google-apps.document', '2026-12-28T18:37:54.348Z', '09_Reference_and_Resource_Catalog (2026-12-28)', 'reference_catalog', ['MULTI'], 'Cross-repository reference catalog', 'Catalog metadata only; verify cited federal and state sources directly before rule encoding.'),
  driveArtifact('1s_AyCC0mn0c_BqYIecMClFhIz8gHleL9nQASFFjT4Uk', '10_API_MCP_and_Database_Schema_Contracts', 'application/vnd.google-apps.document', '2026-12-28T18:33:23.554Z', '10_API_MCP_and_Database_Schema_Contracts (2026-12-28)', 'contract_specification', ['MULTI'], 'API, MCP, and schema contract spec', 'Contract specification metadata only; runtime contracts remain governed by repository schemas and tests.'),
  driveArtifact('14rocVPNHlMY4MYxnRBX4lOWnGqkX8pHuYfZrXaytUpU', '11_Canonical_Data_Dictionary_and_Form_to_IR_Mapping', 'application/vnd.google-apps.document', '2026-12-28T18:33:31.367Z', '11_Canonical_Data_Dictionary_and_Form_to_IR_Mapping (2026-12-28)', 'data_dictionary', ['MULTI'], 'Canonical data dictionary and form mapping', 'Data dictionary metadata only; confirm mappings against current code and agency forms.'),
  driveArtifact('1MrGaI4myCuzVHeYTiPC4R2dj2333ww-7lntmLr9iVbs', '12_Conformance_Vector_and_Test_Traceability_Matrix', 'application/vnd.google-apps.document', '2026-12-28T18:33:45.774Z', '12_Conformance_Vector_and_Test_Traceability_Matrix (2026-12-28)', 'traceability_matrix', ['MULTI'], 'Conformance vector and test traceability', 'Traceability matrix metadata only; does not replace live test execution.'),
  driveArtifact('1QoVG6_nBWqU8EZiw7vEDihbqktZfj_F8swm9o_QMd8U', '13_Security_FTI_Deployment_Runbook_and_Errata_Log', 'application/vnd.google-apps.document', '2026-12-28T18:33:38.757Z', '13_Security_FTI_Deployment_Runbook_and_Errata_Log (2026-12-28)', 'security_runbook', ['MULTI'], 'Security, FTI, and deployment runbook', 'Runbook metadata only; FTI and IRC 7216/6103 boundaries remain subject to agency and legal review.'),
  driveArtifact('1Rs-AzTDb3wkKaStlDCLSJaYkG1ttqN33FGzY3APXo-I', 'JAWN 9-Repository Fix Plan and GitHub Issue Checklist (2026-12-26)', 'application/vnd.google-apps.document', '2026-12-28T18:40:37.203Z', 'JAWN 9-Repository Fix Plan and GitHub Issue Checklist (2026-12-26)', 'remediation_plan', ['MULTI'], 'Active 9-repository remediation checklist', 'Cross-repo issue checklist indexed by metadata only; verify each repository state against live GitHub commits.'),
]);

// These records identify code/data families found in the full repository trees.
// Their presence is provenance, not a claim that their policy content is correct
// or that their code has been imported into this application.
export const RULE_SOURCE_CATALOG = Object.freeze([
  candidate('income-verification-screens', 'snap-benefit-policies', 'SNAP benefit policy packages', 'policy_data', ['SNAP'], '48 states plus D.C.; Alaska and Hawaii are not in these bundles', [
    'rules/snap-fy2026.json',
    'rules/snap-fy2027.json',
  ], 'Current target packages with effective dates and citations; not nationwide jurisdiction coverage.'),
  candidate('income-verification-screens', 'abawd-partner-rules', 'SNAP ABAWD partner rules', 'rule_data', ['SNAP'], 'Federal rule with partner rule package', [
    'rules/abawd/abawd-pl119-21.json',
    'src/partners/abawdRules.js',
    'src/partners/partnerService.js',
  ], 'Separate from benefit-calculation rules and income policy.'),
  candidate('income-verification-screens', 'z3-income-engine', 'SNAP and income Z3 engine', 'engine_logic', ['SNAP'], 'Current target packages only', [
    'src/rules/rulesEngine.js',
    'src/rules/z3Engine.js',
    'src/rules/z3Worker.js',
    'tests/rulesEngine.test.js',
  ], 'Z3 produces a proof-bearing unique result; staff retain final decision authority.'),
  candidate('income-verification-screens', 'policy-controls', 'Versioned SNAP policy controls', 'policy_lifecycle', ['SNAP'], 'Current target packages only', [
    'src/rules/policyControlService.js',
    'src/rules/incomePolicyControlService.js',
    'src/database/openDatabase.js',
    'tests/policyControl.test.js',
  ], 'Synthetic impact tests and human activation are implemented; this is not a multi-program registry.'),
  candidate('income-verification-screens', 'provider-framework', 'Tenant-controlled AI provider framework', 'ai_provider_adapter', ['SNAP'], 'Current target only', [
    'src/ai/providerRegistry.js',
    'src/ai/providerSettings.js',
    'src/ai/incomeExtraction.js',
    'src/server/createServer.js',
  ], 'The runtime defaults to no provider adapters; tests inject synthetic providers.'),
  candidate('jawnarch', 'iee-neurosymbolic-engine', 'JAWNarch neuro-symbolic eligibility engine', 'engine_logic', ['SNAP', 'MEDICAID', 'TANF', 'MULTI'], 'Federal, state, and selected local programs', [
    'artifacts/jawn-iee/source/engine/hybrid/neuroSymbolicEngine/index.ts',
    'artifacts/jawn-iee/source/engine/hybrid/hybridGateway/index.ts',
    'artifacts/jawn-iee/source/engine/z3/z3Solver.service.ts',
    'artifacts/jawn-iee/source/engine/hybrid/eligibilityEngine/facade.ts',
  ], 'Z3 eligibility authority and neural explanation paths are separate; verify each runtime route before porting.'),
  candidate('jawnarch', 'iee-policy-rule-families', 'JAWNarch axioms and governed rules', 'axiom_rule_data', ['SNAP', 'MEDICAID', 'TANF', 'LIHEAP', 'WIC', 'CHIP', 'CCDF', 'MULTI'], 'Federal, state, and selected city packages; not all U.S. jurisdictions', [
    'artifacts/jawn-iee/source/api/db/authority/sources/axiomData/INDEX.md',
    'artifacts/jawn-iee/source/api/db/authority/sources/axiomData',
    'artifacts/jawn-iee/source/engine/policy/governedRules',
    'artifacts/jawn-iee/source/engine/policy/ontologies/ontology/data/state-rules',
  ], 'Includes typed TypeScript axioms and JSON rule families. Coverage varies by program and jurisdiction.'),
  candidate('jawnarch', 'iee-explicit-rules-as-code-registry', 'JAWNarch explicit rules-as-code source registry', 'source_registry_implementation', ['SNAP', 'MEDICAID', 'TANF', 'LIHEAP', 'WIC', 'CHIP', 'CCDF', 'MULTI'], 'JAWN IEE source families; varies by program and jurisdiction', [
    'artifacts/jawn-iee/source/api/db/authority/rulesAsCodeSourceRegistry.ts',
    'artifacts/jawn-iee/source/api/db/authority/rulesAsCodeSourceRegistry.test.ts',
    'research/jawn_source_registry_2026-09-01.md',
  ], 'Pinned source declares 56 explicit families; its tests check source exports and provenance. This is a separate JAWN implementation and its own tests are not run here.'),
  candidate('jawnarch', 'iee-policy-parameter-seeds', 'JAWNarch policy parameter seeds', 'parameter_seed', ['SNAP', 'MEDICAID', 'TANF', 'LIHEAP', 'CHIP', 'CCDF', 'EITC', 'CTC', 'SECTION8', 'LIFELINE', 'WIC', 'MULTI'], 'Federal, state, and selected local parameters', [
    'artifacts/jawn-iee/source/api/db/authority/sources/seedProgramParameters.ts',
    'artifacts/jawn-iee/source/api/db/seeds/seedAllAxioms.ts',
    'artifacts/jawn-iee/source/api/db/seeds/seedTerritoryJurisdictions.data.ts',
    'artifacts/jawn-iee/source/api/db/authority/formalEligibilityRules.ts',
  ], 'Seed and validator presence does not establish complete primary-source provenance or activation.'),
  candidate('jawnarch', 'iee-policy-schema-and-migrations', 'JAWNarch policy database schema and migrations', 'database_migration', ['MULTI'], 'Separate JAWN IEE database boundary', [
    'artifacts/jawn-iee/migrations',
    'artifacts/jawn-iee/source/api/db/create-indexes.sql',
    'artifacts/jawn-iee/source/api/db/rls-policies.sql',
    'artifacts/jawn-iee/source/api/db/lifecycle/drizzleMigrations.integration.test.ts',
  ], 'Migrations are tied to JAWN-owned schemas, roles, and data boundaries; do not run them against this app database.'),
  candidate('jawnarch', 'jawn-partner-snap-medicaid-workflows', 'JAWNarch partner SNAP and Medicaid work flows', 'partner_workflow', ['SNAP', 'MEDICAID'], 'Separate SNAP partner and Medicaid staff paths', [
    'artifacts/jawn-benefits-portal/source/pages/partner/PartnerSubmitCertification.tsx',
    'artifacts/jawn-benefits-portal/source/pages/partner/PartnerBatchUpload.tsx',
    'artifacts/jawn-iee/source/api/routes/partnerPortal.routes.ts',
    'artifacts/jawn-iee/source/api/routes/workRequirement.routes.ts',
    'artifacts/jawn-benefits-portal/source/pages/applicant/MedicaidCEPortal.tsx',
    'artifacts/jawn-benefits-portal/source/pages/eligibility-worker/CommunityEngagementVerification.tsx',
  ], 'SNAP partner certifications and Medicaid staff exemptions are separate; Medicaid exemption evidence requires its own program-specific submission path and authority connection.'),
  candidate('jawnarch', 'jawn-partner-security-tests', 'JAWNarch partner authorization tests', 'validation_test', ['SNAP', 'MEDICAID'], 'Partner organization and staff route checks', [
    'artifacts/jawn-iee/source/api/routes/partnerPortal.routes.contract.test.ts',
    'artifacts/jawn-iee/source/engine/hybrid/neuroSymbolicEngine/snapPolicy.fail-closed.test.ts',
  ], 'Tests cover selected service boundaries; donor suites have not been run in this environment.'),
  candidate('jawnarch', 'policy-reference-service', 'JAWN policy source publication service', 'policy_provenance_service', ['SNAP', 'MULTI'], 'Separate policy-reference database and service', [
    'artifacts/jawn-policy-reference/product-boundary.json',
    'artifacts/jawn-policy-reference/service/migrations/001_jawn_policy_reference.sql',
    'artifacts/jawn-policy-reference/service/migrations/002_policy_publication_provenance.sql',
    'artifacts/jawn-policy-reference/service/fixtures/approved_snap_fy2026.sql',
  ], 'Boundary status is partial; the checked-in approved fixture is advisory and limited to one SNAP reference.'),
  candidate('jawnarch', 'jawn-qc-and-vita-engines', 'JAWN quality-control and tax engines', 'specialized_engine', ['SNAP', 'VITA', 'MULTI'], 'Separate QC and VITA artifacts', [
    'artifacts/jawn-quality-control/source/engine/fns310PolicyRules.service.ts',
    'artifacts/jawn-quality-control/source/ml/snapQcTrees.ts',
    'artifacts/jawn-quality-control/migrations',
    'artifacts/jawn-vita-efile-diy/server/tax/neuroSymbolicHybridGateway.ts',
    'artifacts/jawn-vita-efile-diy/migrations',
  ], 'These are separate products and data systems, not automatically part of benefit eligibility runtime.'),
  candidate('JAWNmono1', 'monolith-neurosymbolic-engines', 'JAWNmono1 neuro-symbolic and hybrid engines', 'engine_logic', ['SNAP', 'MEDICAID', 'TANF', 'MULTI'], 'Federal and selected state/local programs', [
    'engine/hybrid/neuroSymbolicEngine/index.ts',
    'engine/hybrid/hybridGateway/index.ts',
    'engine/hybrid/eligibilityEngine/facade.ts',
    'engine/z3/z3Solver.service.ts',
    'tests/engine/z3FormalRules.test.ts',
  ], 'Separate monolithic version; preserve differences from JAWNarch for comparison and import.'),
  candidate('JAWNmono1', 'monolith-rule-and-parameter-seeds', 'JAWNmono1 rule and parameter seed families', 'axiom_parameter_seed', ['SNAP', 'MEDICAID', 'TANF', 'LIHEAP', 'CCDF', 'EITC', 'MULTI'], 'Many states plus selected local jurisdictions; incomplete coverage varies by program', [
    'api/db/seeds/seedAllAxioms.ts',
    'api/db/seeds/seedZ3FormalRules.ts',
    'api/db/seeds/seedProgramParameters.ts',
    'api/db/seeds/seedTerritoryJurisdictions.ts',
    'api/routes/adminAxiomCoverage.routes.ts',
    'api/routes/policyAxiomCoverageHistory.routes.ts',
  ], 'Seed inventory and jurisdiction rows do not prove each program policy is verified or executable.'),
  candidate('JAWNmono1', 'monolith-policy-and-engine-variants', 'JAWNmono1 policy authoring and decision-table engines', 'engine_variant', ['SNAP', 'MULTI'], 'Selected state rules and federal policy', [
    'engine/policy/zenRuleEngine',
    'engine/policy/rules/formalRules.service.ts',
    'api/routes/zenRuleEngine.routes.ts',
    'api/application/policyImpactSimulator.service.ts',
    'tests/unit/documentationExportRulesAsCode.test.ts',
  ], 'Different engine paths may disagree; keep parity and authority checks explicit.'),
  candidate('JAWNmono1', 'monolith-medicaid-work-requirements', 'JAWNmono1 Medicaid work-hours and exemption workflow', 'program_workflow', ['MEDICAID'], 'Medicaid §4001 staff review path', [
    'api/routes/workRequirement.routes.ts',
    'cases/determinations/workRequirement.service.ts',
    'migrations/20260522950000_task4172_medicaid_work_hours_tracking/migration.sql',
    'tests/unit/workRequirement.routes.test.ts',
  ], 'Staff-side Medicaid evidence references are distinct from SNAP partner activity submission.'),
  candidate('JAWNmono1', 'monolith-partner-snap-et', 'JAWNmono1 SNAP E&T partner portal', 'partner_workflow', ['SNAP'], 'Partner submissions for SNAP E&T', [
    'api/routes/partnerPortal.routes.ts',
    'portal/pages/partner/PartnerSubmitCertification.tsx',
    'api/routes/communityPartnerCertification.routes.ts',
    'tests/unit/routes/partnerPortal.routes.test.ts',
  ], 'The visible partner submission path is SNAP E&T; it does not establish a Medicaid evidence submission path.'),
  candidate('JAWNmono1', 'monolith-income-document-intelligence', 'JAWNmono1 income and document intelligence', 'income_document_logic', ['SNAP', 'MEDICAID', 'MULTI'], 'Program-specific evidence and extraction services', [
    'cases/determinations/incomeVerification.service.ts',
    'documents/classification/documentClassification.service.ts',
    'documents/extraction',
    'engine/neural/documentVision/extraction.ts',
    'tests/documents/incomeVerification.test.ts',
  ], 'Extraction candidates require source review; model output is not a verified determination.'),
  candidate('JAWNmono1', 'monolith-migrations', 'JAWNmono1 database migrations and SQL', 'database_migration', ['MULTI'], 'Separate JAWNmono1 PostgreSQL database and schemas', [
    'migrations',
    'api/db/migrations',
  ], 'The repository has a distinct migration history and role model; do not replay wholesale into this SQLite app.'),
  candidate('qc_platform', 'qc-rule-and-prediction-engines', 'QC sidecar rules and predictive analytics', 'qc_rule_prediction', ['SNAP'], 'QC workflows and selected state policies', [
    'server/domain/eligibility.ts',
    'server/domain/qc_rules.ts',
    'server/domain/second_look_rules.ts',
    'server/domain/second_look_backtest.ts',
    'server/domain/error_rate_forecast.ts',
    'portal/pages/rules.tsx',
    'test/rules.core.test.ts',
  ], 'Separate QC sidecar; do not merge its case data with benefit applications.'),
  candidate('qc_platform', 'qc-snap-staged-jurisdiction-options', 'QC sidecar staged SNAP options by jurisdiction', 'staged_policy_data', ['SNAP'], '56 state, district, and territory folders plus NYC', [
    'research/rules-staging/state',
    'research/rules-staging/office/NY/NYC',
    'research/rules-mining/state-manual-sources.json',
    'research/rules-mining/STATE_UTILITY_CHECKED_2026-10-12.md',
  ], 'Staged utility/BBCE candidates only. Repository notes say source URLs are unchecked and identify incorrect staged values.'),
  candidate('qc_platform', 'qc-source-evidence-catalog', 'QC platform research and source evidence catalog', 'source_evidence_catalog', ['SNAP', 'MEDICAID', 'MULTI'], 'QC product research and candidate federal/state source packets', [
    'research/sources.json',
    'research/sources',
    'research/rules-mining/state-manual-sources.json',
    'research/sources/ml-governance-01-nist-ai-rmf.md',
    'research/sources/federal-workflow-01-handbook-310.md',
  ], 'Includes saved source packets and research indexes; evidence quality varies, and research files do not prove runtime implementation or current legal authority.'),
  candidate('qc_platform_ag', 'repository-inventory', 'qc_platform_ag repository inventory', 'repository_inventory', [], 'Current GitHub default-branch tree only', [
    'README.md',
  ], 'The complete GitHub tree at this pinned revision contains one README and no code, rules, tests, seeds, migrations, or SQL paths. This does not rule out related work in other repositories, Replit projects, or Drive.'),
  candidate('qc_platform', 'qc-database-and-model-seeds', 'QC sidecar SQL schema and synthetic seed', 'database_schema_seed', ['SNAP', 'MULTI'], 'Separate QC sidecar database', [
    'server/db/schema.sql',
    'server/db/001_software_owner_review.sql',
    'server/db/002_clerk_identity.sql',
    'tools/demo/seed.ts',
    'test/db.migrations.test.ts',
  ], 'The demo seed is synthetic; sidecar schema and rules remain separate from the benefits application.'),
  candidate('apsllccode', 'policy-ai-assistance', 'Applied Policy Systems policy extraction assistant', 'policy_assistance', ['MULTI'], 'Policy-analysis prototype, not a benefits jurisdiction catalog', [
    'artifacts/applied-policy-systems/functions/api/ai/evaluate.ts',
    'artifacts/applied-policy-systems/functions/api/ai/extract-logic.ts',
    'artifacts/applied-policy-systems/src/config/ontology.ts',
    'artifacts/applied-policy-systems/src/components/ExtractionEngine.tsx',
    'artifacts/applied-policy-systems/tests/functions/ai.test.ts',
  ], 'Inspiration and candidate implementation only; do not treat generated logic as legal authority.'),
  candidate('apsllccode', 'portfolio-capability-review', 'Existing portfolio capability atlas and evidence ledger', 'portfolio_capability_map', ['MULTI'], 'Six pinned software repositories plus selected Drive/project evidence; not account-wide', [
    'docs/software-capability-review/atlas.md',
    'docs/software-capability-review/sources.md',
    'docs/software-capability-review/review-record.md',
    'docs/software-capability-review/repositories.json',
    'docs/software-capability-review/source-evidence.json',
    'docs/software-capability-review/source-files.jsonl',
    'docs/software-capability-review/reconciliation-summary.json',
  ], 'Prior cross-project review to reuse rather than recreate. It distinguishes implemented, partial, documented, and unassessed evidence; its own report notes 31 unassessed catalogue entries and incomplete account-wide project coverage.'),
  candidate('apsllccode', 'gitbook-documentation-sync', 'APS GitBook documentation publishing workflow', 'documentation_delivery', [], 'Separate APS documentation site', [
    'gitbook-docs.yaml',
    'scripts/sync-gitbook.mjs',
  ], 'Sibling documentation workflow syncs a short allow-list of public docs through a token-backed script with explicit --apply. It is not this app runtime, not agent memory, and was not run because it can publish external changes.'),
  candidate('ogqc1', 'legacy-qc-z3', 'Earlier QC Z3 and prediction implementation', 'legacy_qc_engine', ['SNAP'], 'Older quality-control codebase', [
    'src/engine/z3Solver.service.ts',
    'src/engine/fns310PolicyRules.service.ts',
    'src/engine/snapErrorPrediction.service.ts',
    'src/engine/riskLogic.service.ts',
  ], 'Kept as a separate historical implementation for comparison, not assumed current or correct.'),
  candidate('og2', 'repository-scan', 'og2 repository scan', 'repository_inventory', [], 'No rule-engine scope identified in the scanned tree', [], 'The complete tree contained no matching policy, rule, solver, seed, migration, or SQL paths.'),
  candidate('tax-and-benefits-jawn', 'cms-partner-and-agency-rls-2026-12', 'JAWN CMS 91 FR 33400 partner evidence and agency RLS schema', 'partner_workflow', ['SNAP', 'MEDICAID'], 'Active primary repository at base main 5019bdec', [
    'src/partners/partnerService.js',
    'src/partners/partnerAgencyReport.js',
    'src/database/agencyPostgresSchema.sql',
    'src/database/postgresAgencyStore.js',
    'rules/medicaid/medicaid-community-engagement-pl119-21.json',
  ], 'Tracks active repository Medicaid community engagement (91 FR 33400) partner evidence, signed agency determination support reports, and separate PostgreSQL agency RLS storage. Historical jawnarch and JAWNmono1 snapshots above are retained for provenance after post-November-2026 GitHub retirement.'),
  candidate('rules-jawn', 'active-rules-api-2026-12', 'rules-jawn read-only rules API (December 2026)', 'rule_data', ['SNAP', 'MEDICAID', 'TANF', 'EITC', 'CTC', 'MULTI'], 'Active GitHub repository (historical alias benefit-and-tax-rules)', [
    'Dockerfile',
  ], 'Active Node 22 rules API repository verified on 2026-12-28. Release publishing writes to Neon staging separately from the stateless read-only API.'),
  candidate('vita-tax-preparation', 'standalone-vita-2026-12', 'vita-tax-preparation standalone VITA service (December 2026)', 'specialized_engine', ['VITA', 'EITC', 'CTC'], 'Active GitHub repository with isolated vita_tax_prep database', [
    'package.json',
  ], 'Active Node 26 standalone VITA preparation, review, and admin repository verified on 2026-12-28. Isolated from jawn_platform under IRC 7216 and IRC 6103.'),
  candidate('partner-change-reporting', 'active-partner-reporting-2026-12', 'partner-change-reporting API and portal (December 2026)', 'partner_workflow', ['SNAP', 'MEDICAID'], 'Active GitHub repository (Node 26)', [
    'Dockerfile',
  ], 'Active Node 26 partner change reporting repository verified on 2026-12-28; separate database and signed submission boundary.'),
  candidateAt('qc_platform', '872d2b6ba040ef84c3da95654a889be27b3722eb', 'active-qc-refresh-2026-12', 'qc_platform December 2026 refresh', 'qc_rule_prediction', ['SNAP'], 'Active GitHub repository (Node 26 + Python 3.13)', [
    'server/domain/qc_rules.ts',
  ], 'December 2026 revision of the dedicated SNAP QC sidecar repository; November 2026 snapshot rows remain preserved above.'),
  candidate('tax-benefits-policy-system', 'active-policy-system-2026-12', 'tax-benefits-policy-system bi-temporal engine (December 2026)', 'policy_provenance_service', ['SNAP', 'MEDICAID', 'TANF', 'EITC', 'CTC', 'MULTI'], 'Active GitHub repository (Python 3.12)', [
    'Dockerfile',
  ], 'Active Python 3.12 bi-temporal policy rule repository verified on 2026-12-28; isolated from applicant and case PII stores.'),
  candidate('tax-roundtable-companion-site', 'active-companion-site-2026-12', 'tax-roundtable-companion-site public web and API (December 2026)', 'documentation_delivery', ['TAX_PREPARATION', 'TAX_ADMINISTRATION'], 'Active GitHub repository (Node 26)', [
    'Dockerfile',
  ], 'Active Node 26 public companion repository verified on 2026-12-28; isolated from benefits case data.'),
  candidateAt('apsllccode', '60e0efcd0133858fcf6e4ad087b15c1e5259847f', 'active-aps-refresh-2026-12', 'apsllccode December 2026 refresh', 'portfolio_capability_map', ['MULTI'], 'Active GitHub repository (Cloudflare Pages and Workers primary)', [
    'docs/software-capability-review/atlas.md',
  ], 'December 2026 revision of apsllccode; November 2026 snapshot rows remain preserved above.'),
  candidate('graham-oneill-website', 'active-static-site-2026-12', 'graham-oneill-website static site (December 2026)', 'documentation_delivery', ['MULTI'], 'Active GitHub static site repository', [
    'package.json',
  ], 'Active public static-site repository verified on 2026-12-28; no backend database or agency case records.'),
  ...DRIVE_SOURCE_CATALOG,
]);

export function sourceUrl(repository, commit, path) {
  if (repository === 'income-verification-screens') return null;
  const kind = path.includes('.') ? 'blob' : 'tree';
  return `https://github.com/Nash0984/${repository}/${kind}/${commit}/${path}`;
}

export function sourceId(item) {
  return createHash('sha256').update(`${item.repository}\u0000${item.id}\u0000${item.commit}`).digest('hex');
}

export function sourcePaths(item) {
  return item.paths.map((entry) => typeof entry === 'string'
    ? {
      path: entry,
      url: sourceUrl(item.repository, item.commit, entry),
      location: item.repository === 'income-verification-screens' ? 'workspace' : 'repository',
    }
    : entry);
}
