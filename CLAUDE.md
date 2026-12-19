# agency-benefits-and-tax-platform-jawn: what to remember (earlier name: JAWN the Younger)

Read this before changing the platform. The partner portal, the rules tools and the partner API are parts of it. It holds the purpose, the standards, the research findings and the working agreements, so a new session does not have to rediscover them.

**Historical strategy context:** The purpose, research dates and implementation
snapshots below describe the earlier partner-portal track, not the full current
platform. They are not instructions to narrow scope, redo completed work or
disable existing rules. For current setup use `docs/development-setup.md`; for implementation
inspect live source and tests through the knowledge map.

**This file records decisions and their reasons. It does not limit scope or capabilities.** Anything the user asks for is in scope: new features, routes, pages, tools, connectors, other repositories, the other tracks in `docs/research/`, or changing a decision below. When a request conflicts with a default here, say what the default protects and what the change would cost, then follow the user's call and update this file.

Use [the project knowledge map](docs/engineering/knowledge-sources.md) to distinguish these durable decisions and research pointers from current implementation facts, agent memory, and temporary task history.

## The standard for what is in force (owner direction, 2026-11-29)

A decision, plan or feature is in force only if it is the best available technical standard and the best product for its job. An earlier approval is an input to this test, not an exception to it. Each item needs three things on file: a comparison against the named current standard with tests that prove it, a measured win over the incumbent or manual route on a buyer job, and the comparison with its date and result. No evidence on file means not in force. The design defaults below stand on their stated reasons until a comparison replaces them. The draft North Star is in [`docs/engineering/north-star.md`](docs/engineering/north-star.md), and the first decision tested against this standard is the [build order record](docs/engineering/2026-11-29-build-order-decision.md).

## Purpose

- **The product.** agency-benefits-and-tax-platform-jawn (earlier names: JAWN the Younger, jawn_the_younger, income-verification-screens) is a white-label public benefits and tax platform for state agencies: rules as data checked by a solver, applicant, resident, caseworker, partner and owner workflows, program cases through renewal and appeal, QC corrections, VITA referrals, a support center and a cited rules server. The goal is to sell a system that does the state's job and competes with the researched products. The partner portal is one part. Never narrow the product to the partner portal, SNAP or a workbench. See `.agents/memory/public-benefits-platform-direction.md` and `.agents/memory/build-scope-direction.md`.
- **The problem.** Pub. L. 119-21 sec. 10102 put more adults under the SNAP time limit (ABAWD), and Medicaid community engagement starts for coverage from 2027-01-01. States verify hours and exemptions by phone and paper. Arkansas 2018: 18,000 adults lost coverage while over 95% met the rule or were exempt, so paperwork caused the losses.
- **The partner portal.** Employers, food banks, training programs, clinics and case managers send a signed record of hours or an exemption straight to the state. The person chooses who may send and can stop at any time. The state uses its own data first, so partner records fill the gaps its data leaves.
- **The rules server.** A cited-rules tool (MCP server plus `/rules.html`) answers SNAP and ABAWD rule questions with a citation. No citation means no answer.
- **Where the value sits (strategy).** The record format is easy to copy and CMS or Nava could absorb it. What lasts is signed relationships with partners and states. Build as the implementer, not the owner of the format. The strategy gates phase 3 on one state naming partner records as accepted proof, and the user can decide to go ahead sooner. The research recommends aiming at the 2028-01-01 Medicaid documentation rule ("whenever documentation is reasonably available", 42 CFR 435.557(b)(2)) rather than 2027.

## Design defaults and why

These come from the research and the legal basis. They are the starting position, not a ban. A change is fine when the user chooses it, and the cost is said out loud first.

1. **Records only help.** A record adds hours or shows an exemption. The research made this the condition for civic tech groups to back the work (a tool that reports failures reads as surveillance). Adding a failure report would change who will support it.
2. **The person starts it.** One consent per partner, with an end date of at most 365 days, revocable at any time. The person ID comes from the person's session, so nobody can act for someone else. The 365 day limit is a choice, and a state may want a different one.
3. **No risk score decides a claim.** The review queue is oldest first because the refined design says to drop the score (the earlier Partner Change Reporting sketch used one only to order the queue). A score is possible if the user wants it and accepts the surveillance risk.
4. **Minimum information.** An exemption is a code and dates. A diagnosis would pull in HIPAA and Part 2 duties, so there is no free-text field to hold one.
5. **Held back until a legal review.** Treatment program records (42 CFR Part 2) are not offered in the portal yet. They can be added once an attorney has reviewed the consent. Health facts to SNAP need a signed authorization naming the recipient (45 CFR 164.508). Medicaid health facts hospital to agency is plausibly "payment" (164.501, 164.506); an attorney must confirm.
6. **Follow the current law.** Homeless, veteran and former foster youth are refused with the law named, and a parent is exempt only with a child under 14, per Pub. L. 119-21. Update the rule file when the law or a state's rules change.
7. **Staff approve before a record counts.** Pending records show as pending and do not change a monthly status. A state that accepts certified partner findings directly (the hospital presumptive eligibility model) could turn this review off for those partners.
8. **Every change is audited** in the hash-chained log, by the real actor, and never with a password or code in it.
9. **Cite or refuse.** A rules answer with no citation says so. An entry with `verified: false` is shown as not yet verified, so the reader can judge it.
10. **Not legal advice.** Pages and docs say so, because the research marks several items for an attorney.
11. **A model outage never blocks a decision** (owner direction, 2026-11-29). Model assistance only explains. When the provider is down, slow or returns an invalid answer, the failure is recorded and the authoritative result and the human decision go ahead. Authorization problems still block, because they decide whether data may be sent: withdrawn or missing consent, real data, and a provider policy that changed mid run. This holds in `src/rules/rulesEngine.js` (SNAP, income and candidate evaluations), `src/rules/partnerEvaluationService.js` and `src/programs/programCaseAssistance.js` (program cases). The failure code is stored as `assistance_error_code` or `assistanceErrorCode`, and `src/ai/assistanceFailure.js` holds the shared codes. An unreadable provider configuration still blocks, because it leaves authorization undetermined. An administrator policy test still reports a model failure as a failed test, because it makes no decision.

## Standards and the tech spec

- **Open standard:** `spec/abawd-partner-api.openapi.json`, OpenAPI 3.1, CC0, served at `/api/partner/spec`. Partners sign with Ed25519 over canonical JSON (keys sorted at every level, no spaces, base64). `tests/specSync.test.js` fails when the spec and the code drift (error codes, enums, statuses, the 201 body). Change the spec in the same PR as any partner-facing behavior.
- **Security target for a real deployment** (from the brainstorm): NIST SP 800-53 moderate, StateRAMP where a state requires it for cloud hosting, NIST SP 800-63 identity proofing for partner staff, SNAP confidentiality under 7 CFR 272.1(c), HIPAA and 42 CFR Part 2 handled by sending only a code and dates, recorded consent per partner, signed records plus the hash-chained log.
- **Rules as data:** `rules/snap-fy2026.json`, `rules/snap-fy2027.json`, `rules/abawd/abawd-pl119-21.json`. Each figure carries a citation and a verified flag. Three ABAWD items are still open: the age maximum (statute "over 65" against FNS 18 to 64), state implementation dates for 12 states recorded and the rest not found, and the Indian definitions.
- **Citations to know:** 7 U.S.C. 2015(o), 7 CFR 273.24, 7 CFR 273.2(f) (collateral contacts), 42 CFR 435.557, 42 CFR 435.1110 (hospital presumptive eligibility, the model for certified partners).

## Best practices this repo follows

- Node's supported version and dependencies are declared in `package.json` and locked in `package-lock.json`; do not rely on a copied package count. Tests: `node --test`. Monetary units depend on the service contract: SNAP calculations use whole dollars while income extraction represents gross pay in cents.
- Closed by default: a route needs staff sign-in unless it is marked public. Public POSTs and sign-ins are rate limited.
- Secrets are never stored: passwords are scrypt hashes, session tokens and access codes are stored as SHA-256 only.
- Same answer for every sign-in failure. Lockouts are saved before the error is thrown (an error inside a transaction undoes the count).
- Pages build text with `h()` from `public/shared.js` and never as HTML. CSP allows only same-origin scripts and styles, so no inline script or style.
- Write a test with each change, including one that fails without the fix. Drive a changed page in Chromium (Playwright is installed globally).
- Codacy fails PRs on: a literal BOM or other irregular whitespace, `object[variable] = ...` (use a Map or `Object.fromEntries`), empty arrow functions, a long literal private-key regex, and promise calls without `.catch`. Keep new code clear of these.

## Research map (`docs/research/`)

- `master-findings-benefits-tech-strategy.md`: ranked options, the ten findings, the consolidation plan, next actions.
- `income-verification-brainstorm-and-options.md`: the partner portal evaluation, the security list, the refined person-led design, the legal basis table, the stress test.
- `partner-change-reporting.md`: the sketch of the keyed API, the review queue and the case ledger.
- `open-source-contribution-backlog.md`: the other track. The engine test kit draft was deleted on 2026-11-29 (see Git history).

## Where things are

- `src/partners/partnerService.js` partner records, consent, review, ledger. `src/auth/` staff and person sign-in. `src/server/createServer.js` routes and guards. `src/mcp/` the rules tools. `public/` the pages: `partner.html`, `review.html`, `consent.html`, `rules.html`, `caseworker.html`, `apply.html`, `signin.html`.
- README.md describes each feature and its limits.

## Status against "still to build before a pilot"

Historical implementation snapshot, not a current status report. Keep these entries as historical context; several capabilities have since changed. For current feature descriptions see `README.md` and `docs/development-setup.md`, then verify the relevant source and tests before making a status claim.

| Need | State |
| --- | --- |
| Staff and person sign-in, roles, audit | Done |
| Rate limits, consent expiry | Done |
| Web form for small partners | Done (the browser holds the key and signs) |
| Real consent screen | Done, with staff-issued one-time codes |
| Citation checks | ABAWD file checked; 3 items open |
| Partner key rotation and revocation | Done (2026-11-30): up to 5 keys per partner, staff add and revoke them, a revoked key is refused at once. See `src/partners/partnerKeys.js` and `tests/partnerKeyRotation.test.js`. |
| A way to hand the person's state ID to the partner | Not done |
| TLS, partner authentication beside the signature, access beyond one computer | Not done |
| Identity proofing for partner staff (NIST 800-63) | Not done |
| Earned-income ledger with benefit changes (Partner Change Reporting sketch) | Not done |
| Security review against NIST SP 800-53 moderate | Not done |
| License | Done: Apache-2.0 for code, CC0 for spec, rules and sample data |
| Applicant routes use a 4 digit application number as the only credential | Done (checked 2026-11-29). Applicant routes need a session from a staff-issued one-time 12 character code, stored as a hash, with a 15 minute lock after 5 failures and a session tied to one application number. See `src/auth/applicantAuth.js` and `tests/applicantAuth.test.js`. |
| A state that names partner records as accepted proof | Not found yet. This gates real use. |

## Scope: what else is open

The partner portal is one track. The research also lists the cited-rules MCP server (more tools and a benchmark of 50 navigator questions), an exemption finder, the PolicyEngine and OSCER contributions, the consolidation of the older repositories, and funding steps (Cities Deliver, PBIF). Each is in scope when the user asks. Owner direction, 2026-11-29: the engine test kit (option E in the build order record) is removed, because a test kit is not a real product. The pilot (option D) is not an option either, because a pilot is a step taken once an option is chosen. Owner direction, 2026-11-30: build the whole platform now, and stop the evidence and review checks. The product is the whole platform, not the partner portal alone, and an earlier line here that said "the whole partner portal (option C)" was a misreading. The build order record keeps the cost on file and the order of work is the owner's to record. Use any tool, connector or repository the session offers when it helps.

## Working agreements

- Scope: before describing scope or priorities, read `.agents/memory/MEMORY.md` and inspect the code. Do not use the owner's own sibling repositories (`qc_platform`, `jawnarch`) or their documents as the yardstick for rating this product, and do not attach or clone the owner's private repositories without asking. Sibling code can be borrowed as parts.
- Token spend: do the work in the main session with the fewest tool calls. Start subagents, workflows and connector sweeps only after the user agrees. Before any step likely to use over 100,000 tokens, say the estimate and wait. `.claude/settings.json` enforces the first rule by asking before `Agent` and `Workflow` run.
- The user's preferences for this session: ask clarifying questions before long answers, and keep replies short (answer first, short sentences, numbers and names, no dashes). The user can change these at any time.
- Historical branch workflow: `claude/optimistic-babbage-qscamj` was used during earlier work. It is not an instruction to reset or switch the current branch. Inspect the live Git state and follow `CONTRIBUTING.md`; preserve all existing commits. The owner's 2026-11-09 instruction was to ignore the unrelated `copilot-pull-request-reviewer` check; do not treat that as permission to ignore repository tests or CI findings.
- CI (decided 2026-11-27): GitHub Actions `.github/workflows/standards.yml` is the only CI service. Since 2026-12-18 it runs only on request (`workflow_dispatch`), not on pull requests or pushes, so a merge gets no automatic check. The manual-only checks are `npm audit --omit=dev --audit-level=high`, `npm run references:check` against the last reviewed release (pass it as `prior_release`), `npm run test:coverage` and `npm run build`; run them by hand before a release. The Semaphore project for this repository (`income-verification-screens` in the `jawn` organization) was deleted on 2026-11-28, so new commits get no `ci/semaphoreci/push` status. Older commits keep their failed Semaphore status; ignore it. CircleCI was removed on 2026-11-27 because no CircleCI project existed for this repository, so its config never ran.
- License (decided 2026-11-09): code is Apache-2.0, and the spec, rule files and sample data are CC0. The user said not to hold work for the Maryland ownership question, a secret scan or a lawyer review right now. Do not raise those as blockers again unless the user does.
- Keep secrets, real personal data and real case data out of the repo and the tests. Sample data is synthetic. If real data is ever needed, raise it first, because that is where the security review gates apply.
