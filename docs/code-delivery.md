# White-label applicant code delivery

## Build before the agency is selected

The product owner explicitly requires white-label development before pilot selection.
The implemented feature is a functional **offline, synthetic-only workflow**, not live
messaging. Agency selection, contracts, authentication assurance, actual provider
permissions, consent wording, and real-data retention are onboarding gates, not blockers
for building the platform. See `pilot-communications-policy.html` for those decisions.

## Staff workflow

Open a case on `/caseworker.html` after staff sign-in. Under **Applicant code delivery**:

1. Add a synthetic email such as `synthetic-applicant@example.invalid`, or an SMS fixture
   from `+15005550001` through `+15005550009`. Other destinations are rejected by the server.
2. Explicitly confirm synthetic identity, destination control, and code-delivery consent.
   The contact moves from pending to verified. This is a simulated staff attestation,
   not a real identity-verification service or legally approved consent collection process.
3. Select the verified destination, choose delivered, failure, or timeout simulation,
   and explicitly confirm the send.
4. A newly generated single-use code is dispatched **only inside the offline simulator**.
   The code is not returned to the browser or retained in plaintext. Earlier codes and
   sessions are revoked. The transport result and credential state appear separately.
5. Refresh statuses after manual access revocation, replacement, or applicant activity.
   Withdrawal clears the contact value and conservatively revokes **all applicant access
   for the case**, not only the code associated with that destination.
6. Replace a destination by withdrawing it and adding/verifying a new one; verified
   destinations cannot be edited in place.

The applicant-delivery simulator sends no emails, texts, chat messages, phone calls, or
mail. A “simulated delivered” status is explicitly synthetic. Codes delivered to the
simulator cannot be recovered for manual use. Separately, staff account invitations may
send a one-time Clerk-link code through Resend after an administrator confirms the
recipient's verified work email; that does not enable applicant notifications.

## Per-agency configuration

Administrators can edit the sandbox policy inside the same section:

| Setting | Default | Bounds |
| --- | --- | --- |
| Enabled | Yes, offline only | Boolean |
| Sender label | Agency display name | 1–80 characters, no control characters |
| Channels | Email and SMS fixtures | Email/SMS only |
| Allowed roles | Caseworker and admin | Existing staff roles only |
| Case cooldown | 60 seconds | 1–3600 seconds |
| Case/destination attempts | 3 per 15 minutes | 1–10 |
| Staff attempts | 20 per 15 minutes | 1–100 |
| Agency attempts | 100 per 15 minutes | 1–500 |
| Synthetic contact lifetime | 7 days | 1–30 days |
| Delivered code lifetime | 10 minutes | 1–10 minutes |

The sender label and policy are independent for each exact-host-selected agency store.
Only administrators can change policy. Staff can still withdraw consent and revoke
access when sending is disabled or their send role is removed. Configuration cannot
enable live mode, accept real contacts, select arbitrary providers, or set outbound URLs.
Policy revisions require fresh send confirmation; old requests can only retrieve an
existing result with the same operation key and payload.

Contact lifetime is enforced at access time, including startup, reads, sends, and policy
updates. Expired contact values are cleared; withdrawn values are cleared immediately.
There is no background purge while the process is stopped. This is not a live-data
retention service: non-sensitive operation metadata and the hash-chained audit remain in
the synthetic agency store. Backups and legal holds need an approved real-use design.

## Reliability and privacy

- SQLite reserves the operation, credential, and limit capacity together before dispatch.
  Keys are agency-scoped and hashed. Same-key replays return existing status; changed
  payloads or actors conflict. Double clicks do not dispatch twice.
- Only minimal sender/code/expiry/safety content is constructed in transient memory.
  The simulator does not store or log it. Credential hashes are stored separately.
- Logs and audit contain references, timestamps, policy/consent versions, normalized
  results, and actor/agency metadata, never codes, bodies, or full contact values.
- The UI retains an uncertain request key in memory and offers same-operation retry
  after network/server failures. A full page reload loses that client key; inspect
  persisted history before explicitly requesting a new send. Server limits still apply.
- A timeout remains unknown and is not automatically retried. Failed sends revoke the
  new code. An explicit replacement creates another code subject to the same limits.
- Pending operations found at service startup become unknown. No recoverable plaintext
  secret or automatic retry queue is created.
- Code replacement does not reset failed-authentication counters. Revocation, withdrawal,
  expiry, and policy changes during dispatch cannot reactivate a credential. An already
  dispatched external message could not be recalled if a real adapter is added later.
- Structured request failures retain the server's correlation ID and sanitized error
  handling. Delivery events use the existing hash-chained audit rather than payload logs.

## API

All endpoints require normal staff authentication, same-origin writes, and exact-host
agency selection. Applicant/partner sessions do not authorize them.

- `GET /api/cases/:id/code-delivery`: masked contacts, policy, permissions, recent
  operation history, transport status and credential state.
- `POST /api/cases/:id/code-delivery/destinations`: create a constrained synthetic contact.
- `POST /api/cases/:id/code-delivery/destinations/:uuid/verify`: record the three explicit
  checks and the current synthetic consent version.
- `POST /api/cases/:id/code-delivery/destinations/:uuid/withdraw`: clear contact and revoke.
- `POST /api/cases/:id/code-delivery/send`: explicit confirmation, destination UUID,
  current policy revision, simulation scenario, and UUID operation key.
- `PUT /api/code-delivery/policy`: administrator-only validated policy changes.

Unsupported fields, real destinations, missing confirmations, stale revisions, disabled
channels, and cross-case/agency references are rejected server-side. SQL is parameterized
and UI values are rendered as text using the shared DOM helper, never HTML.

## Provider integration boundary

The default provider is `src/messaging/syntheticProvider.js`; it has no network access.
Do not replace it with an Agent-only MCP call. The application must eventually use an
approved provider's supported application API.

As of November 11, 2026, Resend is configured server-side for a read-only API status check.
The JAWN contact-center source was reviewed and its queue, call-control, callback-reminder,
compliance, and performance patterns were adapted to this app's per-agency SQLite support
workspace. Only synthetic call state and short-lived staff reminders are stored; no phone
provider is connected, and the Agent-only MCP cannot power application code.
The status check does not send email, and this feature still uses only the offline
synthetic provider for delivery. No message adapter, provider delivery, live call, or
provider-connected test has been implemented. Agency consent, approved retention,
sender/caller identity, and operations approval remain required before live operations.
Build delivery only after approval, using the chosen connection's official setup
instructions, permitted test recipients, authenticated callbacks, supported idempotency
semantics, and data-retention controls. Keep real delivery and call recording disabled.
Practice scripts and FAQs in the support UI are draft examples, not agency-approved
benefit guidance. The knowledge base intentionally has no program-specific content until
an agency supplies approved references.

Email notifications and email authentication are different capabilities. Do not claim
an emailed login code satisfies NIST out-of-band authentication requirements. The
existing manual 24-hour code is unchanged; synthetic dispatched codes use 1–10 minutes.

## Verification

`npm test` includes `tests/codeDelivery.test.js`, covering validation, confirmations,
minimal content, hash-only code storage, safe audit metadata, idempotency, failure/unknown
results, explicit replacements, persistent limits, concurrent operations, revocation
races, expiry, contact lifetime, policy and role changes, authentication, origin checks,
and two-agency isolation.

Provider callbacks, actual delivery, agency identity proofing, production ingress,
recording/consent law, and operational/legal retention remain outside offline acceptance.
No publishing is part of this work.

Run `node scripts/check-code-delivery-browser.js` for the optional Chromium-based
staff journey check. It signs into an isolated in-memory app using synthetic accounts,
exercises contact verification, consent, all three delivery outcomes, policy changes,
withdrawal, keyboard confirmation, staff-role restrictions, and layouts at 390/768/1280px.
Screenshots are written to ignored `generated-artifacts/`; it does not touch existing
staff credentials or use a real messaging provider. Chromium must be installed
(`CHROMIUM_PATH` may specify its executable).

Run `node scripts/check-support-contact-center-browser.js` for the optional Chromium
check of the JAWN-derived synthetic phone queue and call controls. It exercises the
staff UI, keyboard start, hold/resume, warm transfer, end, no-destination/no-recording
boundaries, and layouts at 390/768/1280px using isolated test data only.
