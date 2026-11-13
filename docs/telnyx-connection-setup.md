# Telnyx account connection

This pre-client white-label setup verifies platform-level API access only. It
does not enable a channel, approve an agency, collect contacts, purchase numbers,
configure webhooks, send messages, place calls, or enable recording/transcription.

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
change it. There is no live send/call route or inbound provider webhook.

Current support work and code delivery remain synthetic. The server still rejects
live agency profiles. Recording and transcription remain off. A future live
release must add tenant-scoped approval and recipient-consent enforcement,
verified/deduplicated webhooks, retention processing, and explicit agency release
controls before any real contact or dispatch can be enabled. External test calls
and texts always require separate approval.

## Verification

Automated tests use injected mock responses only. They cover missing/restricted
keys, successful access, errors, caching, concurrent checks, response disposal,
credential privacy, and authorization remaining off after a successful probe.
They do not send any external message or place any call.
