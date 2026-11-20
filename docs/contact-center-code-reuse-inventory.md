# Contact-center code and connection inventory

Reviewed November 13, 2026. This is an implementation inventory, not an approval
to collect contacts, connect a provider, or send communications. No external test
messages or calls were sent.

## Current workspace

| Channel or function | What is implemented here | What is not implemented here |
| --- | --- | --- |
| Email | Synthetic support-queue records. Resend is used by a separate staff-invitation flow and its API status check. | No applicant support mailbox, email thread, or live support-message delivery. |
| SMS/text | Synthetic queue records plus a disabled-by-default Telnyx inbound webhook that verifies signatures, checks agency-specific destination bindings, deduplicates events, and stores metadata only. | No outbound SMS delivery. Inbound remains off until each agency has approved and configured its number, key, and data-handling gates. |
| Web/app chat | Synthetic queue records categorized as chat. | No applicant-facing human conversation inbox or live chat connection. |
| Voice/phone | Synthetic interactions, practice call state, handoff, and callback reminders. | No dialing, audio, recording, or transcription. |
| Postal mail | Synthetic mail records and a notice placeholder. | No print, postage, or delivery workflow in this workspace. |
| Push/in-app | Staff can use this support workspace. | No applicant push delivery or in-app message inbox. |

`src/support/supportWorkspace.js` is the agency-scoped SQLite service behind the
shared queue. It stores fictional contact labels, interaction history, assignment,
verification attestations, guidance revisions, and practice-call state; it
rejects contact destinations and free-text case details. Its records are synthetic
and expire. The contact-center screen now uses the full queue across its existing
email, SMS, chat, phone, and mail channels. Phone controls remain specific to phone
records.

The current server rejects any agency profile that is not explicitly marked
synthetic. It has no live-agency runtime into which a Telnyx adapter could be
connected today; a future live mode requires its own approved architecture and
must not be enabled by a provider key or staff-interface toggle alone.

This is a white-label product with no client agency selected yet. Build reusable
provider and approval functionality before a pilot is chosen; do not request or
hardcode one agency's rules. A platform-level provider credential/connection must
remain separate from each future tenant's channel- and purpose-specific consent,
retention, sender/caller identity, and operations approval. Each tenant starts
with all live use off and supplies its own gates.

`src/messaging/communicationProviderStatus.js` checks Resend and Telnyx with read-only API
requests when their server-side keys exist. A verified API connection is not
authorization to send support messages. In this app Resend is limited to staff
invitations. Live delivery, calling, recording, and transcription remain disabled;
channel capability, provider status, consent evidence, agency approvals, and live
authorization are displayed separately. Consent and the other agency approval
records are currently absent.

The platform-owner console now reports the provider options in this inventory by
channel, current **application** connection state, app-adapter readiness, and
whether an option can enable the existing contact-center flow. The owner can save
a default provider preference per channel in the private platform database. That
preference survives application restarts and does not change tenant data,
credentials, branding, channel approvals, or live behavior. It is an auditable
deployment setting, not an adapter: no candidate currently enables the full
contact-center workflow. The built-in synthetic queue remains the demonstration
path.

## Owner repositories reviewed

The repository list available to this workspace contains eight private
repositories: `income-verification-screens`, `jawnarch`, `JAWNmono1`,
`qc_platform`, `qc_platform_ag`, `apsllccode`, `ogqc1`, and `og2`.

### `jawnarch` and `JAWNmono1`

- Both contain real Twilio voice/SMS implementation code, including call controls,
  webhooks, status handling, and consent-related workflows. The concrete voice
  adapter is tied to JAWN's Drizzle/PostgreSQL tables, tenant model, logging, and
  configuration; it is a reference for an adapter, not a drop-in module for this
  app's Node/SQLite service.
- JAWN also contains SMTP email, notification delivery, web push, and print/mail
  services. Renewal reminders and applicant outreach are separate workflows, not
  a shared human-agent conversation inbox.
- `jawnarch` has call-center routes, call logs, and an 11-screen staff UI. The
  live-queue endpoint currently returns zero placeholders for queue, wait, and
  agent metrics (while total calls are database-backed). Its appointment endpoint
  returns a generated confirmation but does not persist the appointment.
- `JAWNmono1` has tests for SMS outreach, Twilio webhooks/IVR, and voice-adapter
  resilience. The presence of tests was checked; those suites were not run as part
  of this inventory.
- Recording is disabled by default in the Twilio call-create options. Separate
  recording and consent code exists, but it does not make recording authorization
  automatic for this app.

### `qc_platform`

- `server/domain/notify/open_providers.ts` includes SMTP email and a configurable
  self-hosted HTTP SMS gateway. It does not provide voice or postal delivery.
- `server/domain/notify/service.ts` has useful channel-preference, consent and
  revocation, quiet-hours, retry, idempotency, and inbound STOP patterns.
- `server/domain/callcenter.ts` has an optional inbound call-center flow with
  hashed caller matching and masked screen-pop. It expects an upstream phone
  system to supply the call; it is not itself a carrier or PBX.
- These services use PostgreSQL and the QC platform's authorization model. Their
  concepts can inform this app, but copying the services directly would not fit
  its SQLite schema and agency routing.

### `apsllccode`

- The Cloudflare mailer and contact-form handler send website inquiries to a
  fixed owner mailbox. They do not create a support inbox or agent conversation
  history.
- The Gmail retention script is prepared but explicitly not installed or
  authorized. It has not processed mailbox messages.

### `ogqc1` and `og2`

- `ogqc1` has an omnichannel help panel with AI policy guidance and phone/SMS
  links. The fallback numbers are literal placeholders; the reminder button has
  no live delivery action. AI policy chat is not a human support inbox.
- `og2` is primarily an embedded/archived copy of that project; no separate
  functioning provider path was identified.

### `qc_platform_ag`

- The repository currently contains only its default AI Studio README. Its tree
  has no application source, tests, or communication integration to reuse.

## Current Replit connections

- **AgentPhone:** the MCP route is ready for assistant/account operations. A
  read-only account overview returned zero agents, zero phone numbers, no
  webhook, and zero calls/messages in the last 30 days. It is callable for
  account management but is not configured to place calls or send messages.
  The separate AgentPhone API route is still `connect`, so the app cannot use
  this MCP connection as its runtime transport. No number was purchased and no
  agent, webhook, call, or message was created.
- **Resend:** the API route is `ready`; a read-only domain query succeeded but
  returned no domains for that connector account. The MCP route is still
  `connect` at the time of this inventory. These historical connector results
  do not establish the status of an agency’s invitation domain. See
  [current staff invitation domain verification](invitation-domain-verification.md)
  for the app's separate verification and delivery paths. Neither provides a
  support inbox.
- **GitHub:** the API route still reports `connect` even though the source
  control connection is shown as connected in Replit. The authenticated GitHub
  command-line access works and listed eight owner repositories; repository code
  was read without modifying any repository.
- **Clerk:** used by the app for staff identity, not a communication channel.
- **Intercom:** its API route is not connected. It could be evaluated as a
  hosted customer-support inbox, but would be a separate vendor data store and
  is not currently usable here.
- **Whop:** not connected and unrelated to contact-center communication.
- **Twilio:** MCP documentation tools are ready, but no application delivery
  API is connected here. No calls or texts were sent.
- **AgentMail and Superhuman:** their MCP connections are ready for assistant
  tasks in the current session. Neither is an app runtime connection. AgentMail's
  separate API route is not connected; Superhuman is a personal mail assistant,
  not a tenant-scoped contact-center adapter. No message content was read or sent.
- **Gmail:** its API connection is not connected. The prepared retention script
  in `apsllccode` is not active.
- **Google Drive:** available for files, not a communication transport.

## Replit connector alternatives compared

Checked November 12, 2026. Replit's catalog contains third-party connectors,
not a Replit-managed phone or contact-center service. A `connect` status means
the account is not connected here; a catalog entry is not a working app
integration.

| Connector | Current status | Fit and limits |
| --- | --- | --- |
| Telnyx | Not found in this workspace's integration catalog. | Could be called through a custom server-side adapter and Replit Secret, but not a managed connector here. |
| Twilio | API connector: `connect`; documentation MCP: `ready`. | Voice/SMS API and existing JAWN code provide the strongest source-reuse path, but the app API is not connected here. |
| AgentPhone | API connector: `connect`; MCP route: `ready`. | The account currently has no agents or numbers. MCP can manage AgentPhone resources, but it is not the app's runtime API. The service is oriented to AI-agent phone identities rather than a complete human-agent inbox. Public pricing lists a $3/month number, $0.13/minute agent voice, $0.02/SMS segment plus carrier surcharges, and $5 signup credit; it is not free ongoing service. |
| Resend | API: `ready`; MCP: `connect`. | A read-only domain query succeeded but returned no domains for the connector account. It can provide email API delivery after sender-domain setup, but not a complete support inbox, voice, or SMS. The app's separate staff-invitation path uses a server-side secret. |
| OneSignal | API: `connect`. | Free plan lists push/in-app messaging for up to 1,000 monthly active users and 10,000 emails/month. SMS/RCS is listed as available, but the public pricing page does not establish a free SMS allowance. It is a notification service, not an agent conversation inbox. |
| Front / Missive | API: `connect`. | Hosted shared-inbox options for email/SMS/social. Front's published annual prices start at $25/seat for single-channel and $65/seat for omnichannel; Missive lists email/SMS/social and a 30-day trial, with API access on paid tiers. Neither supplies physical mail; phone voice still needs separate review. |
| RingCentral | API: `connect`. | Hosted business phone/chat with limited SMS in its base published plans; it is not the app's agency-scoped contact queue or a physical-mail service. |
| WhatsApp Business | API: `connect`. | Meta Cloud API for one messaging channel; not voice, email, a human-agent contact center, or physical mail. |
| Bandwidth, Plivo, Vonage, Sinch, Bird | Not connected to this app. | Voice or messaging API candidates; each needs its own app adapter and channel-specific evaluation. Sinch's Conversation API is messaging, not voice. |
| Gmail / Outlook | Not connected to this app. | Email APIs; do not supply the app's shared, agency-isolated contact-center queue. |
| AgentMail | Assistant MCP ready; app API: `connect`. | AI-agent inbox capabilities are available to Agent, not this app's runtime. |
| Superhuman | Assistant MCP ready; no app API route in the current catalog. | Personal mailbox capabilities are not a tenant-scoped customer-support inbox. |
| Zendesk, Help Scout, Gorgias, Dixa, Kustomer, Pylon | API: `connect`. | Hosted support/contact-center options; none is integrated with this app's local queue. |
| Aircall, Dialpad | API: `connect`. | Phone/contact-center options; no app adapter is connected. |
| Built-in synthetic workspace | Available in this app. | Supports fictional interactions and practice controls, not external delivery or applicant messaging. |

These connectors could support individual channels, but none of the options
reviewed is a free all-channel contact center with this app's agency boundaries,
consent, retention, and physical-mail requirements. Keeping the owner-built
queue and selecting separate transport only where needed avoids moving agency
contact records into an unrelated vendor inbox. [Replit integration overview](https://docs.replit.com/features/integrations/overview) · [AgentPhone pricing](https://agentphone.ai/pricing) · [OneSignal pricing](https://onesignal.com/pricing) · [Front pricing](https://www.front.com/pricing) · [Missive pricing](https://missiveapp.com/pricing) · [RingCentral pricing](https://www.ringcentral.com/office/plansandpricing.html)

## Reuse direction

1. Keep this app's agency-scoped SQLite support workspace as the contact-center
   queue. It already handles synthetic records, assignment, interaction history,
   staff verification, and safe practice controls across the five existing queue
   channels.
2. Reuse the QC consent/revocation and send-idempotency patterns when designing
   channel authorization. Adapt them to this app's data model rather than moving
   its database or tenant model.
3. Use JAWN's phone adapter and notification implementations as references for
   channel-specific transport behavior. Do not import their call-center screens,
   case schemas, or database services wholesale.
4. Treat website contact forms, AI policy chat, notifications, and print notices
   as distinct workflows unless they provide a real agent conversation, routing,
   and history capability.
5. Compare outside providers only after this inventory. The owner selected an
   owner-built queue and previously explored Telnyx as a development path, but the
   final communications provider remains undecided. Telnyx is not connected, and
   the exploration does not authorize live use. All sends/calls remain disabled
   until provider setup and each agency's gates are approved.

## Telnyx evaluation

Telnyx is an exploratory option for voice and SMS transport, not a final provider
choice or the contact-center inbox. A server-only, mock-tested connection checker
verifies account API access when `TELNYX_API_KEY` exists. Account access has not
been verified here. The owner approved merging preparatory work with actual
connection deferred until the final provider is chosen and its app-level
connection is available. No Telnyx Replit integration is configured in this
workspace; application API access and webhook verification use server-side
configuration. See the [setup and status guide](telnyx-connection-setup.md).

The inbound SMS adapter verifies Ed25519 webhooks and maps accepted events into
the exact host-selected agency queue only when that agency is explicitly enabled
and its destination number is bound. The configured demo agencies remain disabled
and unconfigured; no real webhook was configured or exercised. There is still no
outbound support-message service. Each agency's collection, consent, retention,
identity, and operations approvals remain prerequisites to enabling real inbound
collection.

Telnyx's published pay-as-you-go rates currently start at $0.004 per SMS part
plus carrier pass-through, $0.002 per minute for Voice API, $0.0032 per minute
for SIP trunking, and $1 per month for a local number. Rates vary by product,
destination, carrier, and fees; account signup does not make production
delivery free. [Telnyx pricing](https://telnyx.com/pricing)

Telnyx documents a restricted pretrial account: messaging is limited to one
profile, ten outbound messages per day to a verified number, and inbound from
that verified number. Voice is limited to one TeXML app, ten outbound calls per
day to a verified destination, two concurrent outbound calls, and ten minutes
per call; general Call Control applications are unavailable at this level. The
documented $25 pretrial credit is for AI features, not general communications.
These limits are not an approval to test this app or send external
communications. [Pretrial account limits](https://developers.telnyx.com/docs/account-setup/levels-and-capabilities/pretrial)

For US application-to-person texting over local numbers, Telnyx documents
brand and campaign registration, carrier review, and phone-number assignment;
its published guide estimates one to seven business days for brand vetting.
[10DLC registration](https://developers.telnyx.com/docs/messaging/10dlc)

Telnyx's DPA classifies message bodies, call recordings, transcripts, and
communication metadata (including source/destination numbers, dates, times,
duration, and status) as customer data. The DPA places notice and consent duties
on the customer before recording or transcription; the public privacy policy
also says Telnyx's telephone system may record calls for lawful purposes. That
does not establish that API calls are automatically recorded, so the provider's
API-specific recording behavior, service retention periods, deletion controls,
data locations, and subprocessors still need review and written confirmation
before agency approval. The public DPA describes deletion of customer content
after termination subject to legal retention; it does not by itself establish
the app's operational retention schedule. [Privacy policy](https://telnyx.com/privacy-policy) · [Data processing addendum](https://telnyx.com/legal/data-processing-addendum)

Inbound events require a public HTTPS webhook. The app's handler verifies
Ed25519 signatures against the exact raw request body and timestamp, rejects
stale signatures, and requires an agency-bound destination number. Event and
message identifiers are stored as hashes for deduplication while their queue
item exists; distinct delayed events create separate queue entries instead of
overwriting existing state. Message text, sender, destination, and raw payload
are not retained or audited. No provider webhook has been configured or
exercised. [Webhook handling](https://developers.telnyx.com/docs/development/api-fundamentals/webhooks/receiving-webhooks)

JAWN's IVR uses TwiML `Say`, `Gather`, `Redirect`, `Enqueue`, and `Hangup`
verbs, which Telnyx lists as supported in TeXML. That is a useful reuse path,
but the call adapter still depends on Twilio REST operations and Twilio's
request-signature scheme; Telnyx uses its own API and Ed25519 webhook
verification, so it is not a drop-in replacement. The current workspace has no
Telnyx sending/voice adapter (the account checker is read-only). Phone, SMS, email delivery, web/app chat, and postal mail
also remain separate channel capabilities. Telnyx's catalog lists an email API
and fax, but neither is a human-agent conversation inbox; Telnyx does not replace
the owner-built queue or provide physical-mail delivery.
[TeXML/TwiML compatibility](https://developers.telnyx.com/docs/voice/programmable-voice/texml-twiml-compatibility)

The JAWN IVR also prompts callers for an eight-digit case number or the last
four digits of an SSN plus date of birth, then uses case lookup and staff
screen-pop flows. Do not transplant that collection flow into this app: its
current support workspace explicitly rejects case details and real contact
data. Any caller-verification method would need a separate purpose, data
minimization, security, and agency approval review.

This evaluation did not create an account, buy a number, configure credentials,
place a call, or send a message. Recording and transcription remain disabled.
