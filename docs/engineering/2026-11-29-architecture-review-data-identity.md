# Architecture review: data layer and identity (draft)

Status: 2026-11-29. Read only code review of commit b958886. No scanner was run and no control catalog was loaded. The control families named below are the ones to check, taken from NIST SP 800-53 Rev 5, and have not been verified against the OSCAL catalog in this review. Test applied: the standard in `CLAUDE.md`.

## Not reviewed yet

Hosting boundary, agency routing beyond storage, observability, accessibility, supply chain and the rules engine.

## Data layer

| Id | Finding | Evidence | Control family | Result |
| --- | --- | --- | --- | --- |
| D1 | Each agency has its own SQLite database file under `DATA_DIRECTORY/agencies/<id>`. | `src/tenancy/agencyStorage.js:7`, `tests/agencyIsolation.test.js` | AC-4 | Strength. One process still serves every agency, so a router bug could cross tenants. |
| D2 | The engine is `node:sqlite` in WAL mode on one node. Node flags it experimental in the CI log. The approved 2026-10-30 strategy says production runs on each agency's FedRAMP-authorized Postgres. The repo has no Postgres code. | `src/database/openDatabase.js:578` | CP-6, CP-9 | Gap against the approved strategy. Needs an owner decision. |
| D3 | No schema version table. `openDatabase` runs the base schema plus about 15 idempotent add-column steps on every open. | `src/database/openDatabase.js:575` | CM-3, CM-4 | Gap. No ordered migration history, no rollback. |
| D4 | Uploaded documents are plain files. Only support content and platform backups use AES-GCM. | `src/documents/documentStore.js:27`, `src/support/supportWorkspace.js`, `src/platform/platformRecovery.js` | SC-28 | Gap unless the host encrypts the disk, and no evidence of that is on file. |
| D5 | The support content key falls back to `SESSION_SECRET` when its own variable is unset, so one secret serves two purposes. | `src/server/createServer.js:193`, `src/support/supportWorkspace.js:56` | SC-12 | Gap. It should fail closed. |
| D6 | The audit log is a SHA-256 hash chain per agency, verified at startup and at `/api/audit/verify`. Cutting rows off the end is not detectable without an outside copy of the chain head. | `src/audit/auditLog.js`, `src/start.js:193` | AU-9, AU-10 | Strength. No outside anchor for the chain head. |
| D7 | Backup and restore use a manifest, a SHA-256 per file and a rollback directory. | `src/tenancy/agencyRecovery.js` | CP-9, CP-10 | Strength. No restore drill record, recovery point or recovery time on file. |

## Identity

| Id | Finding | Evidence | Control family | Result |
| --- | --- | --- | --- | --- |
| I1 | Staff identity is Clerk, a third party service. Its FedRAMP status was not checked. The strategy asks for agency-controlled identity. | `src/server/clerkGateway.js:38` | IA-2, SA-9 | Open question. Needs a buyer requirement and a check of Clerk. |
| I2 | The code does not enforce multi-factor sign-in. It would be a Clerk setting that this repo cannot show. | no match for MFA terms under `src/` | IA-2(1), IA-2(2), NIST SP 800-63B AAL2 | Unverified. |
| I3 | Applicant access uses a staff-issued one-time 12 character code stored as a hash, a 15 minute lock after 5 failures, a 15 minute idle limit and a 60 minute absolute limit. | `src/auth/applicantAuth.js:10` | IA-5, AC-7, AC-12 | Strength. |
| I4 | Session cookies are `HttpOnly; SameSite=Strict; Secure`. Every sign-in failure gives the same answer. | `src/server/createServer.js:121` | SC-23 | Strength. |
| I5 | Partner key rotation and revocation are not built. | `CLAUDE.md` status table | IA-5, SC-12 | Gap. |

## What the procurement documents require

Eight documents listed in `docs/research/safety-net-jurisdiction-evidence.csv` were tried on 2026-11-29. Two contain hosting and security requirements and are summarized below. Three were read and contain no hosting, database or security requirements beyond HIPAA "as applicable" in Alabama (Alabama 2014 SNAP QC RFP, Connecticut SNAP H.R. 1 RFQ, Iowa eligibility system RFP listing). Four refused automated download and were not read (Delaware, Louisiana, New Hampshire, New York). Two states are a small sample, so this shows what acceptance can look like and not what every state requires.

### Alaska

Alaska Department of Health RFP 2025-1600-0188, Eligibility Modernization Milestone 2, issued 2025-03-24 (`https://github.com/akhealth/RFP-IES-Milestone2/blob/main/00_IES_MILESTONE2_RFP.md`). Line numbers refer to that file as fetched on 2026-11-29.

- **Gate:** the solution must receive an Authority to Operate from the state's Security Assessor before it is deployed, and must meet the CMS security framework MARS-E 2.2 / ARC-AMPE. If no ATO is issued the state owes no further cost and may end the contract (lines 1304 to 1310).
- **Hosted vendors:** a vendor that supplies a hosted or SaaS solution must provide a Type 2 SOC 2 report every year. Missing reports can be treated as a material breach (lines 1438 to 1443).
- **State stack:** its current system runs in the Azure commercial cloud, with PostgreSQL as the primary application database, Java Spring Boot, and a mainframe connector with a PostgreSQL adapter (lines 766 to 800, 880 to 888).
- **Code and accessibility:** delivered code must follow the 18F open source policy and the 18F accessibility and API guidance (lines 1050 to 1060).
- **Hosting:** the vendor is not asked to host the data (lines 1070 to 1072).

### Washington

Washington Department of Social and Health Services competitive solicitation 2223-807, Integrated Eligibility and Enrollment Platform (`https://www.dshs.wa.gov/sites/default/files/2026-09/2223-814%20Exhibit%201%20RFP%202223-807%20IEE%20Platform.pdf`). Line numbers refer to the `pdftotext -layout` output of that file on 2026-11-29.

- **Platform:** a new cloud-native platform on the state's Microsoft Azure Commercial tenant. The principles list cloud-native, extensible, interoperable and secure (lines 84 to 96, 356 to 362).
- **Federal tax data:** compliance with IRS Publication 1075 (rev. 11-2021) section 3.3.1, customer managed key encryption, FTI kept in the continental United States, FIPS 140-2 mechanisms for encryption in transit and at rest where needed (lines 383 to 414).
- **Security and regulatory:** the cloud host must meet HIPAA, FTI, FedRAMP and CJIS requirements, the state Office of Cybersecurity requirements (a 24/7/365 security operations center, a security response SLA, encryption at rest and in transit) and sign a business associate agreement (lines 456 to 474).
- **Availability and scale:** 99.9 percent application availability, horizontal scaling and autoscaling (lines 456 to 500).
- **State stack:** SQL Server for the database, the state's Secure Access Washington authentication service with Azure Active Directory or ForgeRock for access, Kubernetes, and infrastructure as code (lines 520 to 540).

### What this means here

- **Acceptance gate:** in both documents it is the state's own security process (an Authority to Operate in Alaska, the state cybersecurity office and IRS 1075 in Washington), not a named database or a FedRAMP badge alone.
- **Database:** Alaska names PostgreSQL and Washington names SQL Server. Neither names SQLite. A single file database on one node does not meet a 99.9 percent availability and horizontal scaling requirement, so it would need to be ruled out for production or accepted by an assessor.
- **Identity:** both documents have the state supply authentication (Secure Access Washington, Azure Active Directory or ForgeRock in Washington, an IBM access appliance in Alaska). A third party sign-in service for staff, such as Clerk, would need the state's acceptance.
- **Federal tax data:** if the product ever touches FTI, customer managed keys and FIPS 140-2 encryption come into scope.
- **Open source and accessibility:** the Apache license and USWDS use match Alaska's 18F policy.
- **Pilot hosting:** whether a vendor hosted pilot would need a SOC 2 Type 2 report is a question to ask a real agency.

## Recommended order

1. D5: require the dedicated key and refuse to start without it. Small. Needs a test that fails today.
2. D3: add a schema version table and ordered migrations. Medium.
3. D4: encrypt documents at rest with a per-agency key, or record the host disk encryption as the control with its evidence.
4. D2: decide the database engine. SQLite per agency is portable and cheap to run for pilots. Postgres per agency matches the approved strategy and the FedRAMP route. This belongs in the build order record and needs a written comparison. In the two documents read, the state names its own database (PostgreSQL in Alaska, SQL Server in Washington) and requires 99.9 percent availability in Washington.
5. I1 and I2: check Clerk's authorization status, decide whether agency identity providers are required, and enforce multi-factor sign-in. Needs buyer input. In the two documents read, the state supplies authentication.
6. I5: partner key rotation and revocation.

## Not established by this page

Nothing here shows the architecture meets FedRAMP, NIST SP 800-53 Moderate or any state requirement. It lists what the code does and does not do on two areas.
