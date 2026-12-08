# Running on Replit

The income, caseworker, consent, and partner pages retain the imported Node.js/SQLite implementation. Staff identity is managed by Replit-provisioned Clerk, using an Express gateway and a small React authentication bundle built with esbuild. Node.js 22.13 or newer is required. Install the locked packages with `npm ci`; `npm start` builds the staff authentication bundle before starting the server.

Keep app runtime dependencies portable; do not add Replit-only packages to application code. When an integration has no portable application SDK, prefer its standard server-side API and keep credentials in Replit Secrets.

## Required engineering practice for agents

- Before changing code, inspect the current implementation, its callers, data boundaries, and related tests. Treat repository code and passing tests as the evidence of what works; use older notes only to find leads.
- Use [the project knowledge map](docs/engineering/knowledge-sources.md) to find the canonical home for implementation facts, product decisions, research, durable agent memory, and temporary task status. Preserve dated notes, but do not treat them as current implementation evidence.
- Use `skillSearch()` when the right skill is unclear, then read and follow the relevant primary or secondary `SKILL.md`. Load skills because their triggers match the work, not just to claim every skill was used.
- Preserve existing capabilities by extending their current workflows. Do not remove, disable, or replace a working feature unless the user explicitly requests it.
- For user-facing web changes, follow `make-ui-responsive-across-devices` and `meet-an-accessibility-baseline`; verify phone, tablet, and desktop layouts and keyboard focus.
- For uploads, account data, consent, logs, or other personal information, follow `handle-personal-and-sensitive-data` and `validate-and-encode-untrusted-input`. Keep all test fixtures synthetic.
- For server/API changes, follow `instrument-observability-and-graceful-errors`; use safe errors and avoid logging payloads, credentials, or personal data.
- For Clerk changes, follow `clerk-auth`. For a third-party service, read `integrations` and that provider's integration skill before use. Agent-side MCP tools are not application runtime dependencies; connect an integration to the product only when a defined user workflow needs it.
- For LLM behavior, follow `secure-ai-features-against-prompt-injection`; validate and audit model inputs, outputs, and their effect on decisions. Provider adapters and task-specific execution paths exist; actual calls depend on credentials, enabled agency routing and workflow controls. Z3 evaluation and authorized human final decisions remain separate from model suggestions.
- Keep program rules and application records separate by jurisdiction and program. SNAP and Medicaid must never share a decision adapter or determination path. A shared participant experience must not combine their rules, evidence, or legal outcomes.
- Keep synthetic handoffs and adapter tests clearly distinct from live authority integrations. Do not describe a directory link or local simulation as an official application submission.
- Run `npm test` and `npm run build` after code changes. Run the relevant browser checks for UI or auth work. For release work, follow `review-before-shipping`, `security-scan`, and `check-dependency-licenses`; if a review subagent is unavailable, perform the review directly.

Click Run to start the `Start application` workflow, which runs `HOST=0.0.0.0 PORT=5000 npm start`.

## Pages

- `/`: neutral start page; the active identity is displayed and continuation is deliberate.
- `/caseworker.html`: caseworker page on an explicitly configured agency host (requires staff sign-in).
- `/sign-in` and `/sign-up`: branded Clerk staff identity screens, including callback subpaths.
- `/signin.html`: compatibility redirect to Clerk sign-in.
- `/staff-access`: connect a verified Clerk identity to an approved agency staff account.
- `/staff-management.html`: owners and active administrators can list agency staff, create grants, email/reissue invitations, and enable/disable access.
- `/ai-provider-settings.html`: owners and active administrators configure agency-scoped provider profiles and assign registered adapters to explanation, document-assistance, or translation tasks.
- `/setup.html`: agency owner setup after Clerk sign-in, protected by a private Shell code.
- `/platform-owner.html`: private platform-owner setup and console, including app checks, agency directory, owner-account roster, rule-source history, and platform activity history. Owners enter casework through an explicitly selected agency context.
- `/apply.html`: applicant page; staff must issue a one-time code for sample application 4826 from the caseworker screen.
- `/application.html`: public account-free application flow. It records a local case for staff review and does not submit to a public authority; use fictional information only.
- `/programs/index.html`: public directory of program families and jurisdiction-specific listings, including Pennsylvania/Philadelphia entries. It shows verified next steps for listings; directory coverage alone does not imply local application availability or eligibility.
- `/partner.html`: partner portal.
- `/rules.html`: cited rules.
- `/program-cases.html`: source-bound program intake, evidence, evaluation, human decisions and synthetic submission history. See [dated program references](docs/engineering/dated-program-references.md) for coverage and [rules engine standards](docs/engineering/rules-engine-standards.md) for the architecture and live-use boundaries.
- `/eligibility-qc-corrections.html`: assigned eligibility staff follow up on released SNAP QC underissuances, reconcile agency issuance evidence, and retain it on the existing case. See the [QC adapter and operating guide](docs/eligibility-qc-corrections.md).
- `/program-policy.html`: administrator policy parameters, boundary tests, optional model review and explicit activation/correction.

## First owner account

For the **platform-wide owner**, run `node scripts/platform-owner.js setup-owner` in your private Shell, sign in with your own Clerk identity, and open `/platform-owner.html` to enter the one-time code. This role is separate from agency ownership. Setup closes once claimed. The initial owner may grant existing Clerk identities platform-owner access, up to three owner accounts total. Agency administrators cannot change the platform-owner roster. Owners select an agency before entering casework; this does not create an agency staff account or grant agency-administrator permissions. The selection remains until the owner clears it. Casework requests are recorded in the platform and agency audit logs. See `docs/platform-owner.md` for the trust, backup, and verification boundaries. Never paste the code into chat.

The instructions below establish an **agency owner only**.

New agency stores do not create a default staff account. In the project's private Shell, generate a one-time owner setup code:

```
node scripts/staff-admin.js setup-owner --agency synthetic-demo
```

Create or sign in to your Clerk identity at `/sign-in`, then open `/setup.html`. Enter the private code and choose your agency username and display name. Clerk manages your credentials; the app grants this identity owner/administrator access only to this agency. The code expires after 30 minutes, works once, and is replaced by a newly issued code. Only a hash is stored. Do not paste codes or passwords in chat, put them in URLs, or save them in source. Workflow logs never print credentials. Signing up with Clerk alone grants no case access or ownership.

If you already have an administrator account from an earlier version, keep that account and its password:

```
node scripts/staff-admin.js assign-owner admin --agency synthetic-demo
```

Replace `admin` with your actual administrator username. This command preserves the existing account and case history, but does not link it to Clerk. An already authorized administrator can invite that person once sending is approved. If no agency owner is linked to Clerk and owner approval is required, resolve the owner bootstrap with authorized operations before turning on invitations; do not use another agency’s sender. Linking ends legacy staff sessions without changing the local ID, role, or case history.

Ownership is exclusive per agency; once established, setup cannot replace it. The owner cannot be disabled. Normal administrator creation cannot grant ownership. Staff passwords and recovery now belong to Clerk; the app no longer accepts legacy staff passwords/cookies or its old staff password-reset endpoint. Applicant and person/consent sessions are unchanged.

After owner setup, use **Staff management** in the caseworker header for routine staff administration on the selected agency hostname. Both owners and active administrators may grant the administrator or caseworker role. Verify the work email belongs to the intended staff member before sending an invitation. The app sends the address to Resend only for delivery, does not retain it, and binds the 30-minute one-time code to the recipient's verified primary Clerk email. Codes are not returned by the app, displayed in the browser, or written to application logs. Reissuing replaces the old code. Disabling ends local access on the next request and invalidates pending codes; enabling does not restore them. No email is sent during development tests.

### Agency invitation sender

1. Verify the agency’s exact sending domain in Resend and enable sending for it. Provision a separate `sending_access` key restricted to that domain. Use the workspace secrets interface, not source or chat, to set `RESEND_STAFF_INVITE_SENDERS`: a JSON object keyed by agency ID, with `domain`, `domainId` (the Resend domain UUID), and `apiKey` for each configured agency. Domains and keys cannot be shared between agencies. The old `STAFF_INVITE_FROM` setting is not read.
2. Have email operations configure the [isolated invitation domain verifier](docs/invitation-domain-verification.md) for those same agency IDs, domains, and Resend domain IDs. Remove the old `RESEND_API_KEY` from the web app’s secret bindings during cutover; the web app no longer reads it. Do not give the web app the verifier’s Resend credential or upgrade an agency’s delivery key. Without a configured verifier, invitations are unavailable.
3. If the agency explicitly authorizes its owner to approve senders, add its ID to the comma-separated `STAFF_INVITE_AGENCY_OWNER_APPROVAL` setting. No agency enables owner approval by default. An administrator opens **Staff management → Invitation sender** and saves the sender display name, From address, and monitored Reply-to mailbox. The authorized owner confirms those exact details. A platform owner cannot grant approval by using the invitation endpoint.
4. After approval, an authorized administrator can send invitations. Before issuing or replacing a code, the app asks the verifier to confirm the exact agency, domain, and Resend domain ID are still approved and that Resend reports the domain verified and sending enabled. It then sends with the agency’s domain-restricted key. Changing the saved identity clears approval; an approver can also revoke it. Neither public branding nor a provider status badge activates sending. The approver confirms the reply mailbox is monitored; the domain check does not verify that separate mailbox.

Use **Edit details** on an existing staff row to correct its display name or change its
caseworker/administrator role. Username, local ID, Clerk linkage, access status, pending
link codes and case history stay unchanged. Disabled accounts may be corrected without
re-enabling them. Role changes require confirmation in the screen and take effect on the
next request. Self-demotion ends staff-management access after saving; another active
administrator must restore it. The owner must remain an administrator, and the last
active administrator cannot be demoted. Ownership cannot be granted or transferred here.
Edits are audited with before/after names and roles, never credentials; unchanged saves
do not add audit events.

**Staff access history** on that page is read-only and restricted to active administrators,
including the owner. It shows agency account usernames, action and exact UTC timestamp for
grant creation, name/role edits, access-link issuance/consumption and enable/disable events. Refresh shows
the newest 50 entries; **Load older entries** continues through earlier records. It never
returns raw audit details, codes, hashes, Clerk identities or household events. Known staff
actors resolve to agency usernames; private Shell actions are labeled as private staff
administration. Historical free-form actors that cannot be resolved safely are labeled
**Agency operator (legacy record)**, and missing accounts are explicitly unavailable.
The original audit records and hash chain are not modified by viewing history.

For a configured agency, pass its ID explicitly (for example `--agency synthetic-alt`) and open that agency's hostname. Neutral hosts do not choose an agency. Agency-owner access never spans stores; a platform owner may explicitly select an agency context for casework. This context is not an agency staff membership or administrator role and can be cleared from the casework banner.

## Agency routing, storage and safety

Startup does not seed fictional cases. It reads the configured agency profiles and runtime settings, then opens local SQLite files and upload folders for those configured profiles. These are project-local files, not independently provisioned agency databases. The existing `data/app.db` is assigned to `synthetic-demo`; other profiles use `data/agencies/<agencyId>/app.db`. The entire `data/` folder is ignored by Git. No agency is selected as an implicit request default.

See the [tentative PostgreSQL decision for client resident records](docs/engineering/2026-11-20-tentative-resident-storage-decision.md).

Tenant selection for ordinary agency journeys is based on an exact configured hostname. Local loopback and Replit preview hosts provide neutral entry, not Maryland or another implicit agency. Named `.localhost` hosts support local checks; they are not public agency destinations. The selector fails explicitly when an agency has no reachable configured public host. Platform owners can select a casework context from the owner console; the server validates that choice and never uses caller-supplied agency IDs or forwarded-host headers to select tenant data. See `docs/agency-tenancy.md` for the current data layout and staff-admin commands.

Authenticated staff may explicitly remember their own current authorized agency. The central preference stores only a hashed identity key and agency ID, never credentials or case details. Every resume offer rechecks active agency membership and a validated destination. Entry never signs in a remembered user or auto-redirects into their workspace. Revoked or missing membership discards the preference. Sign-out clears host-local applicant, person, and staff sessions and clears any selected platform-owner agency context before Clerk sign-out. Each agency host has its own cookies; a person must sign out of each separately opened applicant/person session before sharing a device.

Reviewers can start the consent handoff before evidence exists using **Help a person manage partner consent** on `/review.html`. Agency administrators can **Register or suspend community partners** there using verified organization types and public keys only. Private signing keys remain with the partner. These are separate from consent, evidence review, and final benefit decisions.

Run `node --test tests/workspaceEntry.test.js` for host-based agency entry and identity boundaries. Use the focused browser checks for the specific public, partner, staff, and owner workflows being changed; these use isolated fixtures and do not test live Clerk sign-in.

Use fictional data only. The account-free application flow records local cases for agency staff review; it does not submit to a public authority. Existing applicant case access and requested SNAP income-evidence routes require an application number or person ID and a one-time code issued by staff after identity verification. Codes and sessions are agency-scoped and separate from staff and consent sessions. Do not enter real household, income, health, or identity information.

Only explicitly configured agency hostnames, loopback aliases, and the runtime-provided `REPLIT_DEV_DOMAIN` are accepted as request hosts. Cross-origin writes remain blocked. Clerk verifies staff sessions; the selected agency database supplies agency staff roles, active status, and ownership. A platform owner is a separate identity checked against the platform owner roster. Selecting an agency adds only the requested casework scope; it does not create or alter an agency staff account. Platform-owner casework requires a selected agency and records each request in both audit logs. Public, applicant, person, and partner requests remain agency-scoped. Caller-supplied identity headers or Clerk profile metadata cannot grant access. The static staff pages keep the Clerk browser SDK loaded to refresh its session cookie. Replit preview framing is allowed only in development. If cookies are blocked in the embedded preview, open the preview in a separate browser tab.

Clerk's managed environment supplies its secret and publishable keys; never copy or print them. The frontend receives only the publishable key. Clerk handles staff account identity data; household, income, medical, and document records are never sent to Clerk. The existing `SESSION_SECRET` is not used. The canonical Clerk proxy is mounted before routes and streams raw request bodies. Development and production Clerk users are separate; do not copy development identity IDs or grants into production. Production owner provisioning must be configured and verified in that target environment before any live rollout. Nothing is automatically published.

## Post-merge setup

`.replit` points to `scripts/post-merge.sh`. The hook checks Node's SQLite runtime, runs `npm ci`, builds the staff UI, and runs the isolated tests before workflow reconciliation. Generated `public/auth-build/` files are excluded from source; `npm start` regenerates them. The hook never resets, reseeds, moves, or relocates agency stores; additive schema initialization remains part of application startup.

See `docs/agency-isolation.md` for the storage and identity boundary and checks required before any production data or live integration is used. `docs/agency-tenancy.md` describes the current routing and staff account commands. Local stores and automated checks use fictional records only. The application does not submit public applications or partner evidence to an authority unless an explicitly approved integration is configured. Do not enter real personal information.

## Synthetic applicant code delivery

Each caseworker case now includes **Applicant code delivery**. Add a constrained fictional
email (`synthetic-applicant@example.invalid`) or SMS fixture (`+15005550001`–`+15005550009`),
verify the synthetic identity/destination/consent, and simulate delivered, failed, or unknown
outcomes. Admins can configure each agency's sandbox policy. No real contacts are accepted,
no messages leave the app, and live delivery cannot be enabled through these settings.
The white-label platform is built before selecting a pilot agency; agency approval gates
real use, not synthetic development. Provider profiles and task routing are configurable per agency.
Server-side adapters exist for OpenAI, Anthropic, Google Gemini, xAI, and OpenRouter; each is registered
only when its server credential is configured, and registration itself makes no model call.
Execution additionally requires an enabled agency route and its workflow controls. Adapter presence
does not establish a live connection or a verified provider call; see `docs/ai-provider-routing.md` and
`docs/code-delivery.md` for boundaries.

## Checks

Run `npm test` for the complete Node test suite. Local use outside Replit remains `npm start` on loopback port 3000.

Run `node scripts/check-staff-management-browser.js` when Chromium is available for the optional isolated synthetic staff-management UI regression. It checks create/reissue, one-time code display, enable/disable, owner/caseworker restrictions, history pagination/refresh/error/retry/empty states, code preservation during history failures, keyboard focus, labels, and phone/tablet/desktop widths. Its test-only gateway uses normal synthetic local sessions to supply the Clerk verified-identity boundary; it does not exercise real Clerk sign-in or modify the running app's users/stores. Screenshots are saved only after dismissing codes, under ignored `generated-artifacts/`.

Run `node scripts/check-program-directory-browser.js` when Chromium is available to verify directory search/filtering, jurisdiction boundaries, applicant and partner entry, keyboard focus, and phone/tablet/desktop widths.

Run `node scripts/check-ai-provider-settings-browser.js` when Chromium is available to verify owner access, repair after invalid saved settings, no-provider state, keyboard focus, and phone/tablet/desktop widths.

Platform ownership has its own encrypted recovery workflow, separate from `scripts/agency-recovery.js`; see `docs/platform-owner.md`. Run `node --test tests/platformRecovery.test.js` for its isolated WAL, tamper, environment, owner-restart, access-revocation, and agency-boundary checks.

Run `node --test tests/platformOwnerMigration.test.js` for isolated owner-storage and agency shadow-account migrations. Run `node scripts/check-platform-owner-browser.js` for isolated platform-owner setup, agency context selection/clear, casework-only permissions, activity-history error/retry/empty states, labels, keyboard focus, and phone/tablet/desktop widths. Its test-only gateway supplies a verified Clerk identity boundary; live Clerk sign-in is not tested.
