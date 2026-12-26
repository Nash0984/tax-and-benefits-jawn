# Telnyx account connection

This pre-client white-label setup verifies platform-level API access only. It
does not enable a channel, approve an agency, collect contacts, purchase numbers,
send messages, place calls, or enable recording/transcription. A separate,
disabled-by-default inbound SMS webhook adapter is available for agency-approved
testing and operation.

## Current status and deferred connection

The final communications provider has not been selected. Telnyx is an exploratory
server-side connection option, not a final provider commitment. Its app credential
is unavailable, and no real account verification has been performed.

The owner approved closing and merging this preparatory work with the actual
provider connection deferred. Merging does not mean that any provider is connected,
that an account check succeeded, or that live contact is authorized. Keep the
support queue synthetic and live messaging, calling, recording, and transcription
disabled.

After the owner chooses the final provider and its app-level connection is
available, use only that provider's server-side adapter for a bounded read-only
account check. Do not request provider credentials before that decision, substitute
an assistant-only MCP connection for an application connection, or use a test
message or call to verify access. The setup below applies only if Telnyx is chosen.

## Setup

1. Add `TELNYX_API_KEY` through Replit Secrets, never through chat or the browser.
   Use a key scoped to read phone-number configuration where Telnyx permits.
2. Restart the application after saving the Secret.
3. Open the staff support workspace's channel-status view. SMS and voice share
   one cached, server-side Telnyx account-access check.

The check uses Telnyx's documented read-only
[`GET /v2/phone_numbers`](https://developers.telnyx.com/api-reference/phone-number-configurations/list-phone-numbers)
with a one-item page, a three-second timeout, and redirects disabled. It discards
the response body without parsing or logging numbers or account fields. Results,
including failures, are cached for 60 seconds and concurrent checks coalesce.

| Status | Meaning |
| --- | --- |
| Not configured | No usable server key is present. No request is made. |
| API access verified | The read-only endpoint accepted the key. This does not establish number ownership, channel readiness, A2P registration, or permission to contact anyone. |
| Key configured; API not verified | The key could not verify this endpoint, including restricted or invalid credentials. |
| Status unavailable | The check failed, timed out, was throttled, or received another unsuccessful response. No raw provider error is exposed. |

No keys, account response fields, phone numbers, or provider errors are returned
to the browser. The connection object deliberately has no send/dial methods.
Removing the Secret and restarting removes platform API access.

## White-label boundaries

The provider account connection is platform-level; it is not a global agency
approval. Each future tenant must independently record channel/purpose consent,
retention, sender/caller identity, and operations approval. Those records and
recipient consent are not implemented as live configuration in this synthetic
runtime. Default authorization is off for every channel; adding a key cannot
change outbound delivery or calling.

## Inbound SMS webhook

The application code contains a server-side Telnyx inbound SMS endpoint at
`POST /api/provider/telnyx/inbound`, but it cannot currently be enabled:
startup no longer loads `config/agency-runtime.json`, and no agency workspace
or destination is configured. Do not use the former file configuration to
activate this endpoint. Tenant registry and provisioning must replace that
configuration before an agency can bind an inbound destination.

Before enabling this route for a real agency, complete that agency's contact
collection, consent, retention, identity, security, and operations approvals.
Then provide `TELNYX_WEBHOOK_PUBLIC_KEY` through Replit Secrets and configure
Telnyx to post each agency's events to that agency's own HTTPS hostname and the
endpoint above. The key is used only to verify Telnyx's Ed25519 signature over
the exact raw body and timestamp header. Requests older than five minutes,
invalid signatures, unsupported events, and destinations not bound to that
agency are rejected. The event body cannot choose an agency.

Accepted inbound SMS events create a separate `awaiting a person` queue item
in the host-selected agency database. Retries are deduplicated by hashed
provider event and message identifiers; delayed events create separate items
and never update an existing interaction. The stored queue item and audit entry
always omit sender numbers, destination numbers, and the raw provider payload.
By default the message body is also discarded. An agency administrator can
submit an inbound-reply content policy in Workspace settings, naming its
purpose, permitted staff roles, and a 1–3650 day expiry schedule. A different
active agency administrator must approve it before future inbound message text
can be retained. No earlier reply is backfilled.

When that policy is active, the message text is encrypted with AES-256-GCM
before it is stored in the selected agency database. The encryption key is
`SUPPORT_CONTENT_ENCRYPTION_KEY` (at least 32 bytes; it does not fall back to `SESSION_SECRET`);
the per-agency key is derived with HKDF and a domain separator. Keep the chosen
secret stable while retained replies exist: changing it makes previously stored
content unreadable. Staff review is available only to roles named in the active
policy, through an authenticated agency-scoped endpoint, and each view is
audited without the text. Expiration removes content and records an audit event.
Approving a replacement policy or disabling retention removes previously
retained reply content. The application does not add data to audit records or
logs, and it never stores sender/destination numbers.

This feature does not make provider receipt safe for a live agency by itself.
Live profiles remain disabled in this development runtime; agencies must
complete their separate consent, collection, security, identity, and operations
reviews before operating a real inbound channel. The development seven-day
queue behavior is not a substitute for a reviewed agency policy.

This adapter receives inbound metadata only. It does not send replies, turn on
outbound delivery, place calls, record or transcribe calls, or mark an agency
approved. No provider webhook was configured or exercised as part of this work.

Synthetic support work and code delivery remain the default. The server still
rejects live agency profiles. Recording and transcription remain off. A future
live release must add tenant-scoped approval and recipient-consent enforcement,
an approved retention schedule, and explicit agency release controls before
any real contact or outbound dispatch can be enabled. External test calls and
texts always require separate approval.

## Verification

Automated tests use injected mock responses only. They cover missing/restricted
keys, successful access, errors, caching, concurrent checks, response disposal,
credential privacy, and authorization remaining off after a successful probe.
Webhook tests use generated signing keys and fictional agency numbers; they do
not contact Telnyx, send any message, or place any call.
