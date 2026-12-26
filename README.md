# Tax & Benefits JAWN

## What this repository is

Tax & Benefits JAWN is the application that agency staff and residents use in the JAWN platform. It runs as one service with its own database. Each agency is routed by host name, with its own branding, rule set and documents.

### What it does

- **Residents:** sign in with a person account, answer an adaptive interview, apply, upload documents, track a case, answer information requests, renew, and ask for a review of a decision.
- **Eligibility rules:** SNAP benefit and income checks, work-requirement (ABAWD) status, Medicaid community engagement, and Medicaid renewals that use agency data first. A solver checks each rule, and every answer carries a citation or says it cannot confirm.
- **Programs:** a catalog of 28 program families, dated program references, an eligibility finder, and a jurisdiction rules page.
- **Caseworkers:** program cases, evidence, information already on file shown before staff ask for more, information requests with due dates, emergency orders that move due dates on open cases, decisions, notices with delivery, appeals and renewals reporting. Staff roles are caseworker and admin, with a platform owner above them.
- **Quality control:** released SNAP findings arrive from qc_platform and become correction work with a supervisor, an assignee and a recorded reason.
- **Partners:** employers, food banks and clinics send signed work-hour or exemption records under a person's consent. Staff review them before they count. The format is an open API spec.
- **Tax:** VITA screening and referral to benefits, with the person's consent.
- **Support center:** email, text, chat, phone and mail, with scripted guidance and consent and retention checks.
- **Messaging:** one-time codes and invitations by email through Resend. Telnyx is optional, and the code only checks account access.
- **AI providers:** an agency chooses a provider (Anthropic, Gemini or any OpenAI-compatible service) for explanations, document help, income extraction and translation. A model outage never blocks a decision.
- **Audit log:** every change is recorded by its real actor in a hash-chained log, with no passwords or codes in it.
- **Rules server:** an MCP server answers rule questions with citations.
- **Administration:** agency branding, policy controls, rule publication, document retention and an owner console.

### Where it sits in JAWN

JAWN is a set of products for public benefits and tax agencies. This repository is the one agency staff and residents sign in to. The others:

- **rules-jawn** (formerly benefit-and-tax-rules): the rules source. This repository holds a pinned copy in `rules/shared` at revision 937c67c, 6,596 records. The app never downloads policy. A script imports each new revision.
- **qc_platform:** a separate SNAP quality control product with its own database. This repository accepts its released findings and turns them into correction work for staff.
- **partner-change-reporting:** a separate product with its own database for signed partner submissions. This repository has its own partner portal, and the two run side by side.
- **tax-benefits-policy-system (Navigator):** a separate product holding a dated policy rule database, kept apart from case records.
- **jawnarch and JAWNmono1:** two versions of the largest JAWN monorepo. The `rules/portfolio` files and the VITA referral contract in this repository were ported from jawnarch. jawnarch also runs as its own service.

Rules are stored as data, and each figure carries its legal citation. A solver checks every answer against those rules. Applicants, caseworkers, community partners and agency owners each have their own workflows. Each agency gets its own branding. Income verification, program cases tied to their sources, optional audited AI assistance, human decisions and policy version control work together. Federal, state and local programs can be shown together, while each agency's and program's rules, evidence, consents and decisions stay separate. Tax-related rule checks do not prepare a full tax return or file one.

It runs with Node.js and the dependencies declared in `package.json` and locked in `package-lock.json`. All people, employers and cases in the sample data are fictional. This overview includes older feature-specific sections: verify their scope against current source and tests before treating a limitation as platform-wide. See `CONTRIBUTING.md` for repository checks and `docs/engineering/knowledge-sources.md` for evidence precedence.

## Run it

You need Node.js 26 LTS (26.13.0 or newer in the 26.x line). Check `node --version` and run:

```
npm ci
npm start
```

Then open:

- Neutral entry and agency selection: http://localhost:3000/
- Program directory: http://localhost:3000/programs/
- Agency workflows require an explicitly provisioned agency service. This checkout currently starts with no agency services configured.

`localhost` and preview hosts are neutral entry points, not implicit agency selections. Startup opens the PostgreSQL platform-control store and does not create agency SQLite databases or upload folders. To use another port, set `PORT` (for example `PORT=3100 npm start`). See `docs/development-setup.md` for current setup boundaries.

Agency staff routes, resident case access, and applications require an agency service. None is configured in this checkout, so do not enter real household or income information.

## Try it

The public program directory is available without an agency account. Agency casework, resident applications, partner submissions, and staff setup require an agency service that is not configured in this checkout. The platform-owner console can record administering-agency information, but it does not provision agency services or create agency staff accounts.

## How it works

- `rules/` holds each fiscal year's SNAP limits, deductions and allotments as dated data, with sources and regulation citations. The tool picks the rule file whose dates contain the application date. To add a year, copy a file, change the numbers and dates, and run `npm test`.
- `src/calculation/` holds the calculation. It takes household facts and a rule set and returns the benefit and every step. It has no database or web code, so it is tested alone.
- Rounding follows one of the choices 7 CFR 273.10(e)(1)(ii) leaves to each State: every deduction and each half-of-income step rounds to the nearest dollar. A State that keeps cents and rounds once, as Georgia does, can differ by $1. In a 3,000-household test the net income differed in about 5% of cases and the benefit in about 1.6%. Matching such a State would need a per-State rounding setting, which this tool does not have yet.
- `src/cases/` and `src/applications/` hold agency workflows that become available when an agency service is configured. The server recomputes every calculation. It never trusts an amount from the browser.
- `src/audit/` keeps an append-only log where each row includes the hash of the row before it. Changing or deleting a row in the middle breaks the chain, and "Check audit log" finds it.
- `src/income/employerRecordSource.js` is where a real income data source plugs in. It reads `sample/employer-records.json` today.
- `public/` holds the static pages and browser entry points.
- Agency host routing and branding configuration are separate from service provisioning; configured hostnames alone do not enable an agency workflow.
- The platform-control store uses PostgreSQL. Agency data services are not configured in the current startup; see `docs/development-setup.md` for the current boundary.

## What the calculation covers

Earned and other income, the earned income and standard deductions, medical costs for elderly or disabled members, dependent care, excess shelter costs with the cap, the gross and net income tests, categorical eligibility, the 30 percent household share, the first-month rules, and the minimum benefit. Figures come from the FNS cost-of-living memos for fiscal years 2026 and 2027 (48 states and the District of Columbia). Citations are to 7 CFR 273.2, 273.9 and 273.10.

It does not cover the homeless shelter deduction, child support payments, utility allowance rules, destitute households, Alaska, Hawaii, Guam or the Virgin Islands, expedited service, work rules, or other programs. Household-size support follows the dated tables, increments, and caps in the rule data; missing source support is reported rather than guessed. Whole dollars only.

## Test it

```
npm test
```

Tests cover the calculation (expected values were worked out from the tables and regulations), rule-file checks, decision paths, the audit chain, uploads, and request safety.

## Not built yet

- A supervisor role who can approve a different amount. Today "Send to supervisor" locks the case until someone returns it.
- A real income data source and the connection to an agency's case system.
- Notices, appeal rights and interviews.
- Translations and phone-sized layouts. The pages are fluid but were checked on desktop only.
- Antivirus scanning for uploaded files, encryption of the data folder and backups.
- Checking that the audit log has not lost rows from its end. Write down the chain head that "Check audit log" shows and keep it elsewhere.

## Earlier version

`project/` holds the first version of the two screens, built for the Claude Design canvas with made-up data and no server.

## ABAWD partner records (feasibility spike)

A test of whether community partners can send SNAP time-limit records (ABAWD hours and exemptions) straight to a state. It is a spike to prove the parts work, not a finished product.

- `spec/abawd-partner-api.openapi.json` is the open standard (OpenAPI 3.1, CC0). It defines two record types: monthly hours and an exemption with dates.
- `rules/abawd/abawd-pl119-21.json` holds the time-limit rules after Public Law 119-21 as dated data: ages 18 to 64, a child under 14, 80 hours a month, the remaining exemptions and the three removed ones. It also says which partner types may send which records. The citations were checked against the law text on 2026-11-09. An entry marked `"verified": false` is still open, and the file lists the open items under `verification`: the age maximum (the statute reads "over 65", FNS guidance uses 64), state implementation dates, and the Indian definitions.
- `src/partners/` checks each record: the Ed25519 signature, that the partner is approved and its type may send that record, that the person has consented, and that the recordId is new. Every accepted or refused record goes into the audit log.
- `scripts/partner-sign.js` is all a partner needs: `node scripts/partner-sign.js keys my-org` makes a key pair, and `node scripts/partner-sign.js sign my-org.key record.json` prints the signed body to send.

Routes: `POST /api/partner/records`, `GET /api/abawd/people/{personId}/months?from=YYYY-MM&to=YYYY-MM`, `GET /api/partner/spec`. The monthly status judges each month by the rule file in force on its first day: `abawd-pl119-21.json` from 2025-07-04, `abawd-pl118-5.json` from 2023-09-01 to 2025-07-03, and unknown before that. An exemption that month's file does not list does not count. The routes `POST /api/admin/partners` and `POST /api/admin/partners/{id}/status` stand in for state staff screens. Consent is covered in the consent sections below.

Medicaid community engagement records use the same channel, signature, consent and staff review. A record that says `"program": "medicaid"` reports hours of work, community service, a work program or an educational program (42 CFR 435.552(a)(1)-(3), (5)), at-least-half-time enrollment (435.552(a)(4)), or dates of being a specified excluded individual (435.554(c)). The codes and partner types live in the `partnerRecords` block of `rules/medicaid/medicaid-community-engagement-pl119-21.json`. Only an agency whose entry in `config/agency-runtime.json` names `medicaidPartnerRuleSetId` takes them; today that is the Pennsylvania demo. Others answer `403 program_not_enabled`. The agency profile's `MEDICAID` setting is the income check connection and does not decide this. The staff review queue shows each reviewer only the programs they are assigned: SNAP records with SNAP access, Medicaid records with Medicaid access. A Medicaid record never changes a SNAP month. Staff with Medicaid access read the month-by-month result at `GET /api/medicaid/people/{personId}/months?from=YYYY-MM&to=YYYY-MM`: excluded, met or short, from approved records only. Facts the agency holds itself (age, Medicare, mandatory groups, SNAP work status, incarceration, income) are not taken from partners.

Not done yet: network access beyond this computer, key rotation, and a government security review. Staff sign-in, the partner web form, the consent screen, consent expiry and rate limits are covered in the sections below.

## Cited-rules MCP server

A reference librarian for AI assistants. An assistant asks a SNAP rule question. The server answers from the rule files in `rules/` and returns the regulation citation with the answer. When the rule files give no cited source, it says "I cannot confirm that" and lists what it can answer. It never answers from memory.

It runs on this computer over standard input and output, reads only the files in `rules/`, makes no network calls and takes no file paths from requests. It needs only Node and adds no installs. Each message is one line of JSON, capped at 64 KiB.

Run it by hand with `npm run mcp`. To use it from Claude Desktop or Claude Code, add this to the MCP server config (use the full path to this folder):

```json
{
  "mcpServers": {
    "cited-rules": {
      "command": "node",
      "args": ["/path/to/tax-and-benefits-jawn/src/mcp/start.js"]
    }
  }
}
```

In Claude Code the same server can be added with `claude mcp add cited-rules -- node /path/to/tax-and-benefits-jawn/src/mcp/start.js`.

## State IEE adapter foundation

The state-IEE adapter foundation validates synthetic profiles in `config/iee-agency-profiles.json`. Within that specific registry, the adapter is an in-memory SNAP test adapter and Medicaid exchange is disabled. This is not a statement that the separate program-case engine has no Medicaid rule packages or workflows; see `src/programs/`, `rules/portfolio/` and their tests.

This is a development boundary, not support for any state IEE system. A live adapter needs the agency's approved vendor contract and sandbox, authentication requirements, allowed data fields, and security review. See `docs/iee-adapter-foundation.md`. Keep using synthetic data; do not publish or enter real household information.

Tools:

- `snap_limits`: gross and net monthly income limits, maximum allotment and standard deduction for any positive whole household size in a jurisdiction on a date. The jurisdiction is required. The 48 states and DC are covered; Alaska, Hawaii, Guam and the U.S. Virgin Islands are refused until their tables are loaded. Both fiscal years cap the maximum allotment for 18 or more people (FY2026 from Pub. L. 119-21 sec. 10101, FY2027 from the FNA memo).
- `snap_benefit`: the monthly benefit for household facts in a jurisdiction, with every calculation step, its rule and its citation. Money facts are whole dollars a month, with no upper limit, because no rule caps household size or income; `earnedIncomePay` takes pay per period in cents and converts weekly pay by 4.3 and every-two-weeks pay by 2.15. Child support paid, an all-homeless household, a utility allowance and first-month proration use the jurisdiction's recorded choices, which only Maryland has; elsewhere those facts get "I cannot confirm that". Facts left out default to 0 or false, and the answer lists the defaults it used.
- `abawd_rules`: the time-limit rules after Public Law 119-21 for a topic (`age`, `dependent_child`, `hours`, `exemptions`, `removed_exemptions`), with each entry's citation and verified flag.
- `abawd_status`: hours and exemption codes by month in a jurisdiction. Each month uses the law in force on its first day (Pub. L. 119-21 from 2025-07-04, the Fiscal Responsibility Act rules from 2023-09-01, unknown before), and all months must fall in one 36-month period.
- `medicaid_community_engagement_status`: the Medicaid community engagement requirement (SSA 1902(xx); 42 CFR 435.550 to 435.563) for one person in one jurisdiction, from `rules/medicaid/`. Unknown facts and unrecorded jurisdiction choices give "unknown". The rules page does not offer it.
- `list_rule_sets`: the id, effective dates and sources of every rule set.

Every result has `citations` and `ruleSetId` in its structured content.

Limits:

- Two ABAWD answers are still open: the age band (the statute reads "over 65", FNS guidance uses 64) and the Indian exemption definitions. The server marks them "citation not yet verified" and, for age, repeats the open question.
- A figure with no citation in the rule file is refused with "I cannot confirm that".
- The maximum allotment has no citation key of its own. It is cited under `householdShare`, the benefit formula.
- The SNAP coverage limits listed under "What the calculation covers" apply to `snap_benefit`.

## Rules page and partner portal

Two pages sit beside the case manager. Both run on the same server (`npm start`).

- `/rules.html` asks the cited-rules tools over HTTP: income limits, SNAP benefit steps, an ABAWD month check, and the rules in force. Every answer names its citation. An entry marked "not yet verified" is shown that way, and the open items from the research (age maximum, state dates, Indian definitions) stay visible. The routes are `GET /api/rules/tools` and `POST /api/rules/tools/{name}`.
- The ABAWD month check uses `abawd_status`: hours and exemption codes by month in, met, short, exempt, not subject or unknown out, with the rule behind each month. It does not decide whether the person received SNAP that month. An agency's rules page answers for the agency's own jurisdiction.
- `/partner.html` lets a partner load a private key file, read a sign-in sheet (CSV with personId, month, activity, hours), approve each row, then sign and send in the browser. The key stays in the page. Rows with problems cannot be approved. The state still checks the signature, partner type, consent and rules on every row. The page can add hours or show an exemption and has no way to report a failure. Treatment program exemptions are held back until a legal review under 42 CFR Part 2, and the three exemptions removed by Pub. L. 119-21 are not offered. Routes: `GET /api/partner/rules` plus the existing partner routes.

The browser signing needs a browser with Ed25519 in Web Crypto (current Chrome, Firefox and Safari).

A partner can hold up to 5 signing keys. An administrator adds a new key under "Signing keys" on the partner access screen (`GET` and `POST /api/admin/partners/{id}/keys`), waits until the partner signs with it, then revokes the old one (`POST /api/admin/partners/{id}/keys/{keyId}/revoke`, with a reason). A revoked key is refused at once and can never be added back. Each change is in the audit log by fingerprint, never by key text. Records signed under any active key are accepted, so the partner API and its spec do not change.

## Research behind the design

`docs/research/` holds the working documents this build follows: the brainstorm and options, the master findings and strategy, the partner change reporting sketch and the open-source contribution backlog. Design points taken from them: the person starts each share and can revoke it, records only help, only a category and dates leave a clinic, the state uses its own data first, and no risk score decides a claim.

## Staff review and case ledger

A record from a partner now waits as pending. It counts in the monthly status only after staff approve it on `/review.html`.

- The queue is oldest first. No score orders it, so a claim is never ranked by a guess about the person.
- Staff approve or decline each record. A decline needs a reason. Both go into the audit log with the reviewer's name.
- A correction replaces the earlier record only when staff approve it, so the old record keeps counting while the fix waits.
- The case ledger lists every record for a person with its source, reviewer and notes. It flags approved records again if the sending partner is later suspended or the person revokes consent.
- A database made before this change keeps counting its old records: they are marked approved by "migration".
- Routes: `GET /api/admin/partner-records?status=pending|approved|declined|all`, `POST /api/admin/partner-records/{partnerId}/{recordId}/review` with `{decision, note}`, and `GET /api/admin/people/{personId}/ledger`.

Still not built: partner sign-in beyond the signature, key rotation, the earned-income ledger with benefit changes from the Partner Change Reporting sketch, and a security review.

## Staff sign-in

Every staff route needs a signed-in account. The applicant page, the partner portal and the rules page stay open, because those people are not staff. The person's consent routes have their own sign-in (see Consent screen). A new route is closed by default.

- **Identity and first run.** Clerk handles staff signup/sign-in, verified email, passwords, recovery, and session management. Public signup grants no agency privileges. Agency owner setup is unavailable until a supported agency-provisioning workflow exists. Staff invitations are available only for configured agency services and expire after 30 minutes; the code is stored as a hash, while a code-keyed HMAC binds it to the intended primary Clerk email without retaining the address. The app never returns the invitation code to the browser.
- **Accounts.** Two staff permission roles: `caseworker` (cases, partner review, ledger) and `admin` (also registers and suspends partners and adds staff). One administrator per agency is additionally designated owner, shown in the caseworker header and staff listing. Ownership cannot be granted through normal staff creation, replaced through public setup, or disabled. Manage Clerk-backed staff using the agency staff-management screen when an agency service is configured.
  For populated Clerk development accounts and the owner’s self-service sign-in codes, see [development account access](docs/development-accounts.md).
- **Credentials and sessions.** Runtime staff APIs accept only server-verified Clerk identities with an active grant in the selected agency database. Legacy passwords and staff cookies are no longer accepted. Historical password hashes remain untouched for data preservation, not as a login fallback. Clerk's browser SDK keeps staff session cookies current and handles sign-out directly. Disabling a local staff grant immediately removes that agency's access.
- **Approval.** Staff invitations and owner-grant attempts are rate-limited; issuing another code invalidates the earlier code. No request header, public metadata, or browser field can select its own staff role or grant ownership.
- **Names on decisions.** The audit log and each decision carry the signed-in person's display name. The `caseworkerName` setting is no longer used.
- **Audit.** Sign-ins, failed sign-ins (never the password), sign-outs, account changes and password changes go into the hash-chained log.

Hosted use requires HTTPS. Clerk's account security settings govern staff sign-in; MFA and enterprise SSO have not been enabled by this change. There is no owner-transfer workflow yet. Development and production Clerk identities are separate. Keep synthetic data only pending security and agency operational review.

## Consent expiry

A person's consent for a partner now ends. The research asks for "one consent per partner, with an expiry, revocable at any time".

- A person's choice goes through `POST /api/person/consents`, and staff record a paper or phone consent with `POST /api/consents`. Both take an optional `expiresOn` (YYYY-MM-DD). With no date, consent lasts 365 days. A date must be after today and no more than 365 days out. Consent lasts through the end of that day.
- Granting again with a new `expiresOn` changes the active consent. Granting with no date to an active consent changes nothing.
- After the end date the partner is refused with `consent_expired` and the date. A revoked consent is refused with `no_consent`.
- A record received while consent was valid keeps its place. Only revoking flags approved records for another look.
- `GET /api/admin/consents?status=ending_soon|active|expired|revoked|all` lists consents for staff. The review page shows those ending within 30 days, and each person's consents sit at the top of their ledger.
- An older database gives each old consent one year from its grant date. A consent with no end date counts as ended.

## Rate limits

- **Partner records.** 600 attempts a minute for each partner ID the sender claims, accepted or refused. Past that the answer is `429 rate_limited` with a `Retry-After` header. The portal stops, keeps the unsent rows approved and shows the wait. Rows already sent are not repeated.
- **Audit log.** A refusal is written to the audit log, so 20 refusals a minute for one partner ID are logged one by one. After that the log gets a single `partner.rejections_suppressed` line for the minute, and a `partner.rate_limited` line when a partner first hits the cap.
- **Public routes.** 300 POSTs a minute per sender address across partner records, consents and applicant uploads, and 30 sign-in attempts a minute. Staff invitations are limited to 5 an hour, and 3 an hour for one recipient.
- **Where counts are kept.** The public route, sign-in and invitation counts are kept in PostgreSQL when the server uses it, so instances share them and a restart keeps them. Partner record counts and rule test counts live in each server's memory and reset on restart.
- **Addresses and emails.** The database holds only an HMAC of each one, keyed with `RATE_LIMIT_SECRET` (at least 32 random characters). Without it the server still starts, logs a warning and uses a random key, so counts reset on restart and instances do not share them. Set it on every hosted copy. Expired rows are deleted at start and once after each stretch of use, never on a repeating timer, so a database that sleeps when idle can sleep.
- **Windows.** Counts use fixed one-minute windows (one hour for invitations), so a burst at a window edge can briefly pass double the limit. Set different numbers with the `partnerLimits` and `rateLimits` options of `createServer`.
- **Behind a proxy.** With `TRUST_PROXY=true`, or on Cloud Run, the sender is the last address in `X-Forwarded-For`. Otherwise it is the connecting address. Check this against the hosting proxy before real use.

## Rules marked "not yet reviewed"

A rule or program table answers if it has a legal source and is in date. When no record says who reviewed it and when, every result that uses it says **not yet reviewed**. Pages show the words, and API and tool answers carry `reviewMark: "not yet reviewed"`. The mark does not mean the value is wrong or right.

On December 26, 2026 this covers 1 of the 6,340 current shared rules and all 50 built-in program tables. Another 5,997 record who checked them and when.

The other 342 are settings an app chose, such as a risk weight or a sample result. No law sets them, so there is nothing to review them against. They say **app setting, no law sets it** instead, and API and tool answers carry `settingMark`.

A rule is still refused when it has no legal source, is retired, is past its effective dates or its recorded review deadline, is withdrawn, is on hold in this app, or conflicts with another version. An expired rule at one level (for example a state) does not block a current rule at another (for example federal). A withdrawn rule still does.

## Consent screen

Until now `/api/consents` was open, so anyone could grant consent for any person. It is staff-only now, and a person manages their own consent at `/consent.html`.

- **Getting in.** A staff member checks who the person is, in an office or on a call, then presses "Give this person an access code" on the review page (or `POST /api/admin/people/{personId}/access-code`). The code has 12 characters in three groups, such as `ABCD-EFGH-JKLM`. It works once, ends after 24 hours, and replaces any earlier unused code. It is shown once and the database keeps only its hash.
- **Signing in.** The person enters their person ID and the code. Spaces, dashes and lower case are fine. A wrong code, the wrong person and an unknown person all get the same answer. Five wrong codes lock that person ID for 15 minutes.
- **Session.** A separate HttpOnly, SameSite=Strict cookie. It ends after 15 idle minutes, one hour in all, or at sign-out. A person session opens no staff route, and a staff session opens no person route.
- **What the person can do.** See their consents, say yes to an approved partner for 3 months, 6 months or 1 year, stop sharing at any time, and share again. A suspended partner is hidden. The person ID always comes from the session, so nobody can act for someone else.
- **Audit.** Code issue, sign-in, failed sign-in (never the code), sign-out, and each consent change go into the log as `person:ID`, with `via: person` or `via: staff`.
- **Routes.** `GET /api/person/session`, `POST /api/person/signin`, `POST /api/person/signout`, `GET /api/person/consents`, `POST /api/person/consents`, `POST /api/person/consents/revoke`.

The access code proves only that a staff member handed it over, so the identity check is as strong as that conversation. Synthetic email/SMS delivery workflows exist separately; they are not evidence of live delivery. A lost code must be reissued, not recovered. Cookies use `Secure`, `HttpOnly`, and `SameSite=Strict`; hosted use requires HTTPS.

## Applicant income access

The income-upload flow uses separate applicant credentials, not staff or partner-consent sessions. In a case's **Applicant access** section, staff confirm an identity check and issue a random 12-character code. The server returns it once and stores only its hash. The code expires after 24 hours and can be exchanged once for an applicant session. Issuing another code invalidates earlier codes and ends existing applicant sessions for that case; staff may also revoke access without issuing a code.

All application status, payroll lookup, document-list, document-upload, and income-submission routes require that applicant's session and reject other application numbers. Sessions end after 15 idle minutes or one hour in total; sign-out ends the server session. Five failed attempts lock sign-in for that application for 15 minutes, with an additional address-based request limit and a generic error for unknown numbers.

Codes and session tokens are not recorded in audit entries or application logs, placed in URLs, or saved in browser storage. Staff identity verification and secure code delivery are agency responsibilities; this feature does not send SMS or email. Existing synthetic records are preserved by additive database tables only.

## License

- The code is under the Apache License 2.0 (`LICENSE`). It carries a patent grant, which agencies and their vendors look for.
- The open standard in `spec/`, the rule files in `rules/` and the sample data in `sample/` are under CC0 1.0 (`LICENSE-CC0`), so anyone can copy and build on them freely.
- Partner registry data, real records and pooled results are not in this repository and are not covered by either license.
