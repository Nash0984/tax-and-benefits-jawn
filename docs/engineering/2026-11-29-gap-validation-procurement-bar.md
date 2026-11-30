# Gap validation against the state procurement bar (draft)

Status: 2026-11-29. Read only. Tests each gap in the three architecture reviews, and each outside connection the application makes, against what a buyer would require. Nothing in this page is approved, and no buyer has confirmed any of it.

## Test applied

A gap counts as a sale blocker only if a buyer document on file requires something the code does not do. The only buyer written requirements on file are two state solicitations, summarized in the [data layer and identity review](2026-11-29-architecture-review-data-identity.md): Alaska Department of Health RFP 2025-1600-0188 and Washington DSHS solicitation 2223-807.

Limits of the test:

- Two documents are a small sample. Four other states refused automated download and were not read.
- Both documents buy a full integrated eligibility platform. That is the job the owner set for this product, so this bar is the target, not a limit to argue down.
- Alaska does not ask the vendor to host the data. Washington requires the state's own Azure tenant.
- No agency has been contacted, so no requirement here has been confirmed with a buyer.

## Gaps that block a sale under this bar

| Id | Gap | What the buyer document requires | Result |
| --- | --- | --- | --- |
| D2 | One node SQLite database per agency, no Postgres code. | Washington: 99.9 percent availability, horizontal scaling, SQL Server. Alaska: PostgreSQL. | Real. Needs an owner decision on the engine. |
| I1, I2 | Staff sign in through Clerk. FedRAMP status unchecked. Multi-factor sign-in is not enforced in code. | Both states supply the authentication service (Secure Access Washington with Azure Active Directory or ForgeRock, an IBM access appliance in Alaska). | Real. Needs a connection to a state identity provider, or the state's acceptance of Clerk. |
| D4 | Uploaded documents are plain files. | Washington: encryption at rest, customer managed keys for federal tax data, FIPS 140-2 mechanisms. | Real. Encrypt per agency, or record host disk encryption as the control with evidence. |
| D5 | The support content key falls back to `SESSION_SECRET`. | Key separation (NIST SP 800-53 SC-12). | Real and small. Refuse to start without the dedicated key, with a test that fails today. |
| New | No ATO package, MARS-E mapping, SOC 2 Type 2 report or hosting boundary on file. | Alaska: an Authority to Operate from the state Security Assessor before deployment, or the state owes nothing. A yearly SOC 2 Type 2 report for hosted vendors. | Real, and missing from all three reviews. This is the actual gate. `replit.md` states the current setup is for development, not an agency production deployment. |
| G5 | SNAP and Medicaid separation. | `replit.md` rule: SNAP and Medicaid never share a decision adapter. | Unverified. `programCaseEvaluation.js` splits SNAP from the generic path with a `snapWorkflow` flag. Shared state was not checked. A read only check settles it. |

## Gaps that are real but do not block a sale

| Id | Gap | Why it does not block |
| --- | --- | --- |
| D3 | No schema version table or ordered migrations. | Built 2026-11-30 (PR #41): a `schema_migrations` table and 13 named, ordered changes. No rollback yet. An assessor may ask for change control (CM-3). |
| D7 | No restore drill record, recovery point or recovery time. | Backup and restore work. Washington's 99.9 percent figure makes the drill evidence useful later. |
| I5 | Partner key rotation and revocation not built. | Built 2026-11-30 (PR #42). Neither state document mentions it, and it is part of the partner portal inside the platform. |

## Gaps dropped

| Id | Finding | Reason |
| --- | --- | --- |
| G1 | A model outage blocked decisions. | Resolved by PRs #35 and #36. |
| G2 | The model call sits inside `evaluate`. | A code structure issue, not a buyer requirement. The test of identical results with assistance on, off and failed (`tests/rulesEngine.test.js:198`) already holds the guarantee. Keep as a hygiene task. |
| G3 | The model summary is free text. | Low risk. Pages render text without HTML. |
| G4 | Supervisor override. | No override path exists. `escalate` parks a case and `releaseEscalation` returns it, so no unbounded award can happen. The only fault is the error message at `src/cases/caseService.js:477`, which tells staff to send a case to a supervisor "to award a different amount", and no such award exists. Correct the message or build the path. |

## Connectors the application makes

| Connection | State | Result under the bar |
| --- | --- | --- |
| Clerk (staff identity) | Live in the Replit setup. | Gap, see I1 and I2. |
| AI providers (OpenAI, Anthropic, Gemini, xAI, OpenRouter) | Five adapters. None proven live. Assistance is off by default, real data is blocked, and a model outage no longer blocks a decision. | Not a gap if sold with assistance off. OpenRouter is a reseller and would be the hardest to defend in a security review. `docs/ai-provider-routing.md` already blocks real applicant data until vendor terms and security review are complete. |
| Resend (staff invitations) | Sends the staff email address only. Retains nothing. | Not a gap. List it as a sub-processor in any SOC 2 or ATO package. |
| Telnyx (messaging and voice) | Deferred. No credential, no account check, live contact disabled. | Out of scope until the owner chooses a provider. |
| Cloudflare Turnstile | Referenced in code at 3 places. | Not read. Needs a check of what data it receives. |
| Replit (host, secrets store) | The current host. | Not an acceptable production boundary on its own. Washington requires the state's Azure tenant. Portability to a buyer tenant is the question to settle with D2. |

## What the review did not cover

- Accessibility against the 18F guidance that Alaska names, and WCAG 2.2 AA.
- Whether the application can be deployed into a state owned tenant (container, infrastructure as code). Not checked.
- Rule data citations and verified flags against "cite or refuse".
- Whether any buyer wants the product at all. The [build order decision](2026-11-29-build-order-decision.md) records that no buyer evidence exists for any option.

## Recommended order

1. The bar above is the target. The order across tracks is the owner's to record in the build order record.
2. D5, then the G4 error message. Both are small.
3. G5 read only check.
4. Draft the ATO and SOC 2 gap list against MARS-E 2.2, and ask one real agency whether a vendor hosted pilot needs a SOC 2 Type 2 report.
5. Decide D2 and I1 with the owner, with a written comparison.
