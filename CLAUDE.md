# Income Verification Screens: what to remember

Read this before changing the partner portal, the rules tools or the partner API. It holds the purpose, the standards, the research rules and the working agreements, so a new session does not have to rediscover them.

## Purpose

- **The problem.** Pub. L. 119-21 sec. 10102 put more adults under the SNAP time limit (ABAWD), and Medicaid community engagement starts for coverage from 2027-01-01. States verify hours and exemptions by phone and paper. Arkansas 2018: 18,000 adults lost coverage while over 95% met the rule or were exempt, so paperwork caused the losses.
- **The partner portal.** Employers, food banks, training programs, clinics and case managers send a signed record of hours or an exemption straight to the state. The person chooses who may send and can stop at any time. The state uses its own data first, so partner records fill the gaps its data leaves.
- **The rules server.** A cited-rules tool (MCP server plus `/rules.html`) answers SNAP and ABAWD rule questions with a citation. No citation means no answer.
- **Where the value sits (strategy).** The record format is easy to copy and CMS or Nava could absorb it. What lasts is signed relationships with partners and states. Build as the implementer, not the owner of the format. Phase 3 starts only after one state names partner records as accepted proof. Aim at the 2028-01-01 Medicaid documentation rule ("whenever documentation is reasonably available", 42 CFR 435.557(b)(2)), not at 2027.

## Rules that must not be broken

1. **Records only help.** A record adds hours or shows an exemption. No field, form or route may report that someone failed a requirement.
2. **The person starts it.** One consent per partner, with an end date of at most 365 days, revocable at any time. The person ID comes from the person's session, never from a request body.
3. **No risk score decides a claim.** The review queue is oldest first. The research said to drop the fraud score.
4. **Minimum information.** An exemption is a code and dates, never a diagnosis. There is no free-text field to hold one.
5. **Held back for legal review.** Treatment program records (42 CFR Part 2) are not offered in the portal. Health facts to SNAP need a signed authorization naming the recipient (45 CFR 164.508). Medicaid health facts hospital to agency is plausibly "payment" (164.501, 164.506); an attorney must confirm.
6. **Removed exemptions stay removed.** Homeless, veteran and former foster youth are refused with the law named. A parent is exempt only with a child under 14.
7. **Nothing counts until staff approve it.** Pending records show as pending and never change a monthly status.
8. **Every change is audited** in the hash-chained log, by the real actor, never with a password or code in it.
9. **Cite or refuse.** A figure with no citation in the rule file is refused. An entry with `verified: false` is shown as not yet verified, never hidden.
10. **Not legal advice.** Pages and docs say so. Items the research marks "attorney" need a lawyer.

## Standards and the tech spec

- **Open standard:** `spec/abawd-partner-api.openapi.json`, OpenAPI 3.1, CC0, served at `/api/partner/spec`. Partners sign with Ed25519 over canonical JSON (keys sorted at every level, no spaces, base64). `tests/specSync.test.js` fails when the spec and the code drift (error codes, enums, statuses, the 201 body). Change the spec in the same PR as any partner-facing behavior.
- **Security target for a real deployment** (from the brainstorm): NIST SP 800-53 moderate, StateRAMP where a state requires it for cloud hosting, NIST SP 800-63 identity proofing for partner staff, SNAP confidentiality under 7 CFR 272.1(c), HIPAA and 42 CFR Part 2 handled by sending only a code and dates, recorded consent per partner, signed records plus the hash-chained log.
- **Rules as data:** `rules/snap-fy2026.json`, `rules/snap-fy2027.json`, `rules/abawd/abawd-pl119-21.json`. Each figure carries a citation and a verified flag. Three ABAWD items are still open: the age maximum (statute "over 65" against FNS 18 to 64), state implementation dates for 12 states recorded and the rest not found, and the Indian definitions.
- **Citations to know:** 7 U.S.C. 2015(o), 7 CFR 273.24, 7 CFR 273.2(f) (collateral contacts), 42 CFR 435.557, 42 CFR 435.1110 (hospital presumptive eligibility, the model for certified partners).

## Best practices this repo follows

- Node 22.13 or newer, no dependencies. Tests: `node --test`. Money is whole dollars.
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
- `engine-test-kit-free-trial-offer-draft.md`, `open-source-contribution-backlog.md`: the other tracks.

## Where things are

- `src/partners/partnerService.js` partner records, consent, review, ledger. `src/auth/` staff and person sign-in. `src/server/createServer.js` routes and guards. `src/mcp/` the rules tools. `public/` the pages: `partner.html`, `review.html`, `consent.html`, `rules.html`, `caseworker.html`, `apply.html`, `signin.html`.
- README.md describes each feature and its limits.

## Status against "still to build before a pilot"

| Need | State |
| --- | --- |
| Staff and person sign-in, roles, audit | Done |
| Rate limits, consent expiry | Done |
| Web form for small partners | Done (the browser holds the key and signs) |
| Real consent screen | Done, with staff-issued one-time codes |
| Citation checks | ABAWD file checked; 3 items open; `qc_platform` values are placeholders |
| Partner key rotation and revocation | Not done |
| A way to hand the person's state ID to the partner | Not done |
| TLS, partner authentication beside the signature, access beyond one computer | Not done |
| Identity proofing for partner staff (NIST 800-63) | Not done |
| Earned-income ledger with benefit changes (Partner Change Reporting sketch) | Not done |
| Security review against NIST SP 800-53 moderate | Not done |
| A state that names partner records as accepted proof | Not found yet. This gates real use. |

## Working agreements

- Ask clarifying questions before long answers. Replies are short: answer first, short sentences, numbers and names, no dashes.
- Branch `claude/optimistic-babbage-qscamj`. After a merge: `git fetch origin && git checkout -B claude/optimistic-babbage-qscamj origin/main`, then push normally (a force push is denied). Open a draft PR, subscribe to it, and fix Codacy and CI findings. The Copilot reviewer check can fail with no output and is not this repo's CI.
- Never put secrets, real personal data or real case data in the repo or in tests. Sample data is synthetic.
