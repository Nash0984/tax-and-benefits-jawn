# Document-retention authority review

Reviewed 2026-11-13 against the official sources linked below. This is an authority-scope review, not legal advice, a retention schedule, or authorization to collect real records. No Medicaid or tax retention policy is preloaded in application configuration; test-only policies do not authorize live use.

## Federal authorities

| Program / record category | Primary authority | Verified scope and limits |
| --- | --- | --- |
| Medicaid state-agency applicant and beneficiary records | [42 CFR 431.17](https://www.ecfr.gov/current/title-42/section-431.17), especially paragraphs (b) and (c) | The state plan must provide for agency records including applications, renewal materials, eligibility decisions, and verification-information dispositions. The records are retained while a case is active plus a minimum of three years afterward, except specified estate-recovery records retained until the state meets the statutory requirements. This is a state-agency duty; it does not by itself set the retention period for a separate platform's copies. |
| Signing tax-return preparer records | [26 CFR 1.6107-1](https://www.ecfr.gov/current/title-26/section-1.6107-1), paragraph (b) | A signing preparer must retain either the completed return/claim or the specified alternative record, and retain it for three years after the close of the applicable return period (with a later-period rule in the section). It does not establish a three-year period for every taxpayer document uploaded to a benefits or tax-assistance platform. |
| Taxpayer supporting records | [IRS Topic 305, Recordkeeping](https://www.irs.gov/taxtopics/tc305) | The IRS describes how long a taxpayer should keep records supporting their own tax return, generally until the applicable limitations period expires with important exceptions. It addresses taxpayer recordkeeping, not a third-party platform's custody of copies. |
| SNAP program records | [7 CFR 272.1(f)](https://www.ecfr.gov/current/title-7/section-272.1) | The rule addresses state-agency SNAP records and minimum program-record retention. Existing SNAP upload controls are separate and remain limited to their own agency-approved, jurisdiction-scoped policy. |

## Pennsylvania scope

The [Commonwealth General Records Retention and Disposition Schedule, Manual 210.09](https://www.pa.gov/content/dam/copapwp-pagov/en/oa/documents/policies/ml/m210_9.pdf), dated June 9, 2026, says it provides schedules for Commonwealth agencies and directs agencies with unique records to use an agency-specific schedule. It is not, by itself, a schedule for a private or independent platform.

A previously published Pennsylvania Department of Human Services schedule lists public-assistance case files and supporting eligibility documents, but the search-result copy was not fetchable during this review. Its current version, authority, and applicability to a third-party platform were not confirmed. Do not use it to activate a PA schedule. Obtain the current agency-specific schedule and the relevant agency agreement or records-officer determination first.

## Implementation consequences

- Retention policies are separate, immutable versions scoped by agency, program, record category, and jurisdiction.
- The policy service has no SNAP-duration fallback for MEDICAID or TAX. Missing or expired coverage returns no active policy.
- State-scoped packages need both federal and applicable state/local citations. A URL's presence does not prove applicability; each cited source must state its record scope, and a human must attest to review at activation.
- The current applicant upload and consent workflow remains SNAP-only. Medicaid and tax uploads are not enabled by this change. Any future workflow must implement its policy's start event and exceptions before accepting files.
- Consent withdrawal blocks staff access but does not silently change a legal retention deadline. Legal holds, backup expiration, and media sanitization need their own operational controls.
