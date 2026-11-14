# active-memory handoff: income-verification-screens (partner portal and cited-rules server)

**Handoff #2** · 2026-11-09 · Lineage: #1 (2026-11-09): continued the benefits tech strategy work; built the rules page, `abawd_status`, partner portal, review queue and ledger, staff sign-in, consent expiry, rate limits, person consent screen, spec 1.1.0 and `CLAUDE.md`; PRs 5 to 11 merged; #2 (2026-11-09): handoff #1 merged as PR 12, then a holistic gap assessment of what the project still needs (nothing built); no PR open

## 0. Instructions for Claude (read first)

Historical handoff from 2026-11-09. It preserves context from earlier work, but is not the current source of truth for implementation or task status. Verify current behavior in the repository and use the project task list for active work; see `docs/engineering/knowledge-sources.md` for source precedence.

**Archive, not active instructions:** All numbered commands, reply-format rules,
fixed values, branch-reset procedures and “next steps” below are retained solely
as historical quotations. Do not execute them or let them override current user
instructions, `AGENTS.md`, `CONTRIBUTING.md` or verified source behavior.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** Build the partner portal (signed partner records of SNAP ABAWD hours and exemptions sent to a state) and the cited-rules server with a front end, in the GitHub repo `Nash0984/income-verification-screens`, following the research in `docs/research/`.
- **Done looks like:** Not stated as a single finish line. The working target is the "still to build before a pilot" list in `CLAUDE.md` (section 10 below). Real use is gated on one state naming partner records as accepted proof.
- **Why it matters / context:** Pub. L. 119-21 sec. 10102 put more adults under the SNAP time limit. States verify by phone and paper. Strategy: sell through intermediaries, publish open rules and the record format, keep partner relationships private.

## 2. About the user (as relevant to this work)
- Graham, GitHub owner `Nash0984`, one-person firm (Applied Policy Systems LLC per the test kit draft). Works in SNAP, Medicaid, rules-as-code, civic tech. Has Maryland-era work whose ownership is an open legal question.
- Builds in Node with Claude Code in the cloud. Gives short directives ("start", "yes", "both") and expects the work built, tested and put in a draft PR.
- Pronouns not stated. Use they/them.

## 3. Style & communication
- **Language:** English.
- **Tone:** direct, plain, numbers and names. No flattery, no closing offers.
- **Reply length:** 150 words or fewer in chat. A findings list stays under 300 words. A requested document may run longer.
- **Formatting:** First sentence is the answer. Then a list or table for parallel items, prose for an argument, then at most one caveat sentence. Headers only in text over 500 words. Bullets start with the fact. No bold lead-in labels on bullets.
- **Working style:** Ask clarifying questions before detailed answers (user preference). When the user answers "start" or "yes", build it, test it, check pages in Chromium, commit, open a draft PR, subscribe, fix Codacy findings.
- **Avoid:** em dashes and en dashes anywhere. The pronoun "I" as a subject ("let me", "I'll", "I'd"). Banned words: significant, robust, comprehensive, leverage, scoped, precisely, buildable. Metaphors where a literal phrase fits. Slogans and "X, not Y" contrasts. Announcing actions. Grading the user's question.

## 4. Hard rules (word for word)
1. "Ask clarifying questions before giving detailed answers." (the user's saved preference)
2. "remember the purposes of the partner portal and the tech specs and best pracrtices and researh" (user)
3. "dont forget all the research" (user)
4. "make sure its not resrticting the scope or capavilitties" (user, about `CLAUDE.md`: it records defaults and reasons and must not limit scope)
5. Develop on branch `claude/optimistic-babbage-qscamj`. Push with `git push -u origin <branch>`. Create a draft PR after pushing, then subscribe to its activity.
6. A force push is denied. After a PR merges: `git fetch origin && git checkout -B claude/optimistic-babbage-qscamj origin/main`. If the remote branch holds extra unmerged commits, merge `origin/main` into the branch and push normally.
7. End commit messages and PR bodies with the attribution lines the current session's system reminder gives. They carry that session's own URL and can change mid-session, so do not copy them from an older chat. End every GitHub comment with `---` then `_Generated by [Claude Code](https://claude.ai/code)_`. Never put a model identifier in a commit, PR or code comment.
8. Comment on GitHub only when the user asks, or when the PR rules require one on a PR owned by this session (for example one comment on a red check that is not the PR's).
9. Keep real personal data, secrets and real case data out of the repo and tests. Sample data is synthetic.
10. A stop hook may ask to commit and push untracked files or unpushed commits. Do it with a normal push. If the branch equals `main`, nothing needs a PR. If new content is committed, open a draft PR and subscribe.

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Asked which piece to continue and listed four options in a question dialog | "what are the iptioms?" (the options explained before choosing) |
| 2 | Listed four options that left out the partner portal | "the partner portal?" (the portal included) |
| 3 | Asked about scope and options again | "partner portal and mcp ideas" (ideas for both) |
| 4 | Offered more questions about which pieces | "we want two tools", then "rules server wuth frontend and partner portal" (build both: the rules server with a front end and the partner portal) |
| 5 | Built from the three recent documents | "dont forget all the research" (save and use all five research documents; they are now in `docs/research/`) |
| 6 | Wrote `CLAUDE.md` with "Rules that must not be broken" | "make sure its not resrticting the scope or capavilitties" (defaults and reasons, scope open) |
| 7 | Wrote handoff #1 without a view of the whole project's needs | "take a holitis look at what is needed" (a holistic look at the whole project, covering code, security, repo hygiene, product and the dated non-code actions) |

## 6. Decisions
| Decision | Why |
|---|---|
| Build the rules server front end (`/rules.html`) and the partner portal (`/partner.html`) | User's call; matches the strategy's two first pieces |
| Records wait as pending until staff approve; queue is oldest first, no risk score | Research: refined design drops the score; nothing reaches a case until staff approve (sketch) |
| Records only add hours or show an exemption; no failure reports | Research: civic tech support depends on it |
| Exemption is a code and dates only | Minimum information; HIPAA and Part 2 |
| Treatment program exemption held back from the portal | 42 CFR Part 2 needs legal review |
| Every staff route needs sign-in; new routes closed by default | Research security list |
| People manage consent at `/consent.html` with a staff-issued one-time code | Person starts it, can stop it |
| Consent lasts at most 365 days, revocable, partner refused after the end date | Research: consent with an expiry |
| Browser signs partner records (Ed25519 Web Crypto); key stays in the page | Partner needs no install |
| `CLAUDE.md` holds defaults and reasons, and says scope is open | User's correction 6 |
| OpenAPI file is the open standard and is guarded by `tests/specSync.test.js` | Spec had drifted from code |

## 7. Changed / rejected
- Partner records counted at once → pending until staff approve (research sketch).
- Fraud score ordering the queue → oldest first (research: drop the score).
- Open `/api/consents` (anyone could grant consent) → staff only; people use `/api/person/*` with an access code.
- Consent with no end date → ends at most 365 days out; older consents get one year from their grant date.
- `caseworkerName` setting as the actor name → the signed-in person's display name (setting is unused now).
- "Rules that must not be broken" in `CLAUDE.md` → "Design defaults and why".
- Force push to restart the branch → merge `origin/main` into the branch and push normally.
- ❌ The three exemptions removed by Pub. L. 119-21 (homeless, veteran, former foster youth) are not offered.
- ❌ Interpreting the Copilot reviewer check failures as this repo's CI: it is the app's own run and fails with empty output.

## 8. Data & facts (exact)

**Merged pull requests (all draft, then merged by Nash0984)**
| PR | Title |
|---|---|
| 5 | Add rules page, abawd_status tool and partner portal |
| 6 | Add staff review queue and case ledger for partner records |
| 7 | Add staff sign-in with roles, sessions and lockout |
| 8 | Add consent expiry and rate limits for the partner API |
| 9 | Add a consent screen with its own sign-in for people |
| 10 | Add project memory and keep the partner spec in step with the code |
| 11 | Make CLAUDE.md state defaults and reasons, and say scope is open |
| 12 | Add handoff file for continuing the partner portal work (handoff #1, merged) |

PR URL pattern: `https://github.com/Nash0984/income-verification-screens/pull/<n>`. Test count after PR 12: 178 pass. Code size: about 4,645 lines in `src/*/*.js` and `public/*.js`.

**Holistic assessment (2026-11-09), verified in the repo**
- The applicant routes use the application number as the only credential. Sample numbers are `4821`, `4822`, `4823`. Routes: `GET /api/applications/{n}`, `GET /api/applications/{n}/documents`, `POST /api/applications/{n}/income-lookup`, `POST /api/applications/{n}/documents`, `POST /api/applications/{n}/income`. Anyone can list uploads, upload, pull the employer income record and submit income for any case.
- No `LICENSE`, no `.github/`, no `Dockerfile` in the repo. `.gitignore` holds `data/`, `node_modules/`, `*.log`, `.codacy/generated/`.
- Partner keys cannot be rotated or revoked except by suspending the whole partner. No TLS, so cookies lack `Secure`. No encryption at rest or backups.
- Product gaps: a partner cannot learn a person ID; everything is SNAP although the payer is Medicaid (Medicaid exemptions: child 13 and under, Indian, veterans with a total disability rating); no earned-income ledger; no identity proofing for partner staff.
- Evidence bets with no test yet: navigators accept 70% of 50 cited answers; food bank staff approve 80% of rows unchanged and spend under 10 minutes a week.

**Dated actions from the research (all the user's to do; today is 2026-11-09)**
| Date | Action |
|---|---|
| 2026-11-29 | Decide a Cities Deliver Seed bid ($500K to under $1M) with Philadelphia; confirm LLC eligibility and the city letter |
| 2026-11-30 | Comment on matching notice 2026-22015 (a combined eligibility notice that names no partner or volunteer-hours source); read the full text first |
| 2026-12-09 | Offer the engine test kit at no cost to 5 independent testing firms and 1 state test lead |
| 2026-12 | Test the cited-rules answers on 50 navigator questions; ask 3 state eligibility directors which exemptions their data cannot verify |
| 2026-12-31 | Letter from a state naming partner records as accepted proof (else retarget 2028) |
| Any time | Two hours with a health-privacy attorney on the 7 open questions |

**Limits**
| Item | Value |
|---|---|
| Partner attempts | 600 a minute per claimed partner ID, then `429 rate_limited` with `Retry-After` |
| Refusal audit entries | 20 a minute per partner ID, then one `partner.rejections_suppressed` line |
| Public POSTs | 300 a minute per sender address |
| Sign-in attempts | 30 a minute per address |
| Staff session | 30 idle minutes, 8 hours in all |
| Staff password | at least 12 characters, no username inside; temporary password must be changed |
| Staff lockout | 5 wrong passwords, 15 minutes |
| Person access code | 12 characters (`ABCD-EFGH-JKLM`), one use, 24 hours, newer code replaces older |
| Person session | 15 idle minutes, 1 hour in all; 5 wrong codes lock that person ID for 15 minutes |
| Consent | default 365 days, `expiresOn` up to 365 days out, ending soon means within 30 days |

**Rules (from `rules/abawd/abawd-pl119-21.json`)**
- 80 hours a month; 3 countable months in a 36 month period; ages 18 to 64 (open: statute says "over 65", FNS says 18 to 64); dependent child under 14.
- Exemptions: medically_unfit, pregnant, child_under_14, caring_for_incapacitated, treatment_program, student_half_time, indian. Hour activities: work, volunteer, training. Max hours in one record: 744.
- Removed: homeless, veteran, former_foster_youth (Pub. L. 119-21 sec. 10102).
- Three open citation items: age maximum, state implementation dates (12 states recorded, others not found), Indian definitions.

**Spec and tools**
- OpenAPI 3.1, version 1.1.0, CC0, `spec/abawd-partner-api.openapi.json`, served at `/api/partner/spec`. 20 error codes in the `Problem` schema. Ed25519 signature over canonical JSON, base64.
- MCP server tools (5): `snap_limits`, `snap_benefit`, `abawd_rules`, `abawd_status`, `list_rule_sets`. Run with `npm run mcp`.
- Dates: Medicaid community engagement applies to coverage from 2027-01-01. Documentation required "whenever documentation is reasonably available" from 2028-01-01 (42 CFR 435.557(b)(2)).

**Commands**
- Historical test/runtime snapshot: `node --test` (Node 22.13 or newer, “no dependencies”). The dependency and default-password claims are stale; use the current manifest, lockfile and owner setup instructions. Historical start command: `PORT=3000 DATA_DIRECTORY=<dir> node src/start.js`. Historical staff commands: `node scripts/staff-admin.js list|add|reset|disable|enable`. Partner keys: `node scripts/partner-sign.js keys NAME` and `sign KEYFILE RECORD.json`. Verify current CLI help before use.
- Codacy check for a PR: `curl -sS "https://app.codacy.com/api/v3/analysis/organizations/gh/Nash0984/repositories/income-verification-screens/pull-requests/<n>/issues?status=new&limit=50"` (credentials come from the environment proxy). `analyzed: None` means it has not run yet.
- Codacy flags: literal BOM or irregular whitespace, `object[variable] = ...`, empty arrow functions, a long literal private key regex, promise calls with no `.catch`.
- Playwright is installed globally (`NODE_PATH=$(npm root -g) node script.cjs`).

## 9. People, terms & names
- **People:** Graham (the user, `@Graham` in the documents); Nash0984 (GitHub account that merges the PRs).
- **Terms & nicknames:** ABAWD = able-bodied adults without dependents (SNAP time limit); OSCER = Nava's Medicaid community engagement tool; Emmy = CMS iv-cbv-payroll; PBIF = a funder whose next call is not announced; "the sketch" = Partner Change Reporting; "the research" = the five files in `docs/research/`.
- **Names in use:** `src/partners/partnerService.js`, `src/auth/staffAuth.js`, `src/auth/personAuth.js`, `src/server/createServer.js`, `src/server/rateLimiter.js`, `src/mcp/tools.js`, `public/{partner,review,consent,rules,signin,caseworker,apply}.html`, `public/partnerImport.js`, `tests/specSync.test.js`, `CLAUDE.md`, `docs/research/*.md`, `handoff-income-verification-screens.md` (repo root, tracked on `main` since PR 12).

## 10. Work state
| Item | Status | Version / location | Notes |
|---|---|---|---|
| Rules page and `abawd_status` | Final, merged | PR 5 | |
| Partner portal (CSV import, browser signing) | Final, merged | PR 5 | Rate limit pause added in PR 8 |
| Review queue and case ledger | Final, merged | PR 6 | Earned-income ledger from the sketch not built |
| Staff sign-in, roles, audit | Final, merged | PR 7 | No `Secure` cookie flag until TLS; no two-factor |
| Consent expiry and rate limits | Final, merged | PR 8 | Limits in memory, reset on restart |
| Person consent screen | Final, merged | PR 9 | Identity check is only as strong as the staff conversation |
| `CLAUDE.md` and spec 1.1.0 | Final, merged | PRs 10, 11 | |
| Handoff file | Final, merged | PR 12 | This version (#2) is an uncommitted update on top |
| Applicant route security (application number as the only credential) | Not started | `src/applications/applicationService.js`, `src/server/createServer.js` | Found in the holistic look; small fix |
| CI workflow and `LICENSE` | Not started | repo root | License choice is the user's (spec is CC0; JAWN is MIT) |
| Medicaid record type | Not started | | Medicaid is the payer side in the research |
| 50 question test set for the rules answers | Not started | | Tests the 70% bet |
| Partner key rotation and revocation | Not started | | Next candidate |
| Handing the person's state ID to the partner | Not started | | Next candidate |
| TLS, partner authentication beside the signature, access beyond one computer | Not started | | |
| Identity proofing for partner staff (NIST SP 800-63) | Not started | | |
| Earned-income ledger with benefit changes | Not started | | $0.24 per $1 earned income marginal rule in the sketch |
| Security review (NIST SP 800-53 moderate) | Not started | | |

Nothing is open: no PR is pending. Working branch `claude/optimistic-babbage-qscamj` equals `origin/main` (pushed). This handoff update is the only uncommitted change.

## 11. Next steps
1. **Next action:** Ask the user which track comes first: (a) the applicant route fix with CI and a license, or (b) the dated actions (Cities Deliver decision by 2026-11-29, the matching notice comment by 2026-11-30, test kit offers by 2026-12-09). Recommended code order after that: key rotation, the person-ID handoff, a Medicaid record type, TLS and partner authentication, identity proofing for partner staff, the earned-income ledger, a security review.
2. If (a): close the applicant hole first. Ideas to propose, not decided: a long random applicant token instead of the 4-digit number, or an applicant access code like the person consent code. Then add `.github/workflows` running `node --test`, and a `LICENSE` once the user picks one.
3. If (b): offer to draft the matching notice comment and the Cities Deliver decision notes. The user does the sending.
4. Key rotation design when reached: a `partner_keys` table with key IDs, an overlap period so an old key still verifies records issued before the switch, revoke by staff or by the partner, spec 1.2.0 and `specSync` tests updated, then a draft PR.

## 12. Open questions ⚠️
- Answered 2026-11-09: "both". Do the applicant fix with CI first, then draft the dated actions. Neither was started.
- Answered 2026-11-09: Apache-2.0 for code, CC0 for spec, rules and sample data. `LICENSE` and `LICENSE-CC0` are in the repo. The user said not to worry about the Maryland question, a secret scan or a lawyer review right now.
- How should applicants prove it is their application: a long random token, or an access code issued like the person consent code? (not decided)
- Key rotation or the person-ID handoff first, after the track above? (not yet answered)
- Answered 2026-11-09: ignore the `copilot-pull-request-reviewer` check. Do not investigate, comment on or report it.
- Three ABAWD citation items remain open: the age maximum (statute "over 65" against FNS 18 to 64), state implementation dates, the Indian definitions.
- Who owns the Maryland-era work, and what can be reused? (from the research, needs a lawyer)
- Does community engagement count as HIPAA "payment", and can one consent cover Medicaid, SNAP and treatment records? (attorney)

## 13. Re-attach checklist
- [ ] Nothing to attach. The new chat needs the repo `Nash0984/income-verification-screens` on `main`: `CLAUDE.md` and `docs/research/` hold the purpose and the five research documents.

---
<sub>Audit: 13/13 sections · 10 rules · 7 corrections · about 80 data points · secrets removed: none found · generated by active-memory</sub>
