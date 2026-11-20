# Staff invitation domain verification

Resend verifies control of the sending domain through DNS. Its
[domain lookup](https://resend.com/docs/api-reference/domains/get-domain) reports
the domain ID, name, verification status, and sending capability.
Resend’s [key permissions](https://resend.com/docs/api-reference/api-keys/create-api-key)
allow domain lookup with a `full_access` key, but not with a `sending_access` key.
The separate verifier holds the domain-lookup key. The web app uses only
domain-restricted delivery keys and a verifier access token.

## Configure only after email operations approval

1. Confirm the agency authorized use of its exact sending domain. Verify the
   domain in Resend, enable sending, and record the domain UUID from the same
   Resend account that issues the domain-restricted delivery key. The verifier’s
   allowlist records the operations-approved agency assignment; a Resend DNS
   result alone does not associate a domain with an agency. Confirm each
   delivery key’s restriction in Resend: the key string does not encode its
   permissions.
2. Run `node src/messaging/startInvitationDomainVerifier.js` in a **separate,
   access-restricted runtime with its own secret store**. Do not run it as
   another workflow or process in the web app's workspace or share its
   credential store with the web app. The verifier binds to `127.0.0.1:3001`
   by default. `INVITATION_DOMAIN_VERIFIER_HOST` and
   `INVITATION_DOMAIN_VERIFIER_PORT` override the bind settings. Put it behind
   a trusted HTTPS reverse proxy reachable by the web app; keep the plaintext
   listener private. Disable proxy caching and credential logging, and restrict
   access and request rates at the proxy.
3. In the verifier runtime only, set `INVITATION_DOMAIN_VERIFIER_RESEND_KEY` to
   the approved Resend credential. Set `INVITATION_DOMAIN_VERIFIER_AGENCIES`
   to a JSON object keyed by agency ID. Each value contains **only** `domain`
   and `domainId`, for example:

   ```json
   {
     "synthetic-demo": {
       "domain": "mail.example.invalid",
       "domainId": "f36010a8-c16f-4adb-925f-5fac83f371b1"
     }
   }
   ```

4. Generate a separate random service token in a password manager (32–256
   letters, digits, underscores or hyphens; use at least 256 bits of entropy).
   Store it as `STAFF_INVITE_DOMAIN_VERIFIER_TOKEN` in both runtimes, using
   their secret stores. Set `STAFF_INVITE_DOMAIN_VERIFIER_URL` in the web app
   to the verifier's HTTPS origin, with no path, query, or credentials. The
   web app’s `RESEND_STAFF_INVITE_SENDERS` uses the same mappings, plus each
   agency’s own `sending_access` key as `apiKey`. Before cutover, remove any
   legacy `RESEND_API_KEY` bindings from the web app’s workspace and hosted
   environment. Do not copy that key to the verifier; provision a dedicated
   credential there. Rotate or revoke a former account-wide app key through
   Resend after checking for any other users of it.
5. Check the verifier using an authenticated `GET
   /v1/invitation-domains/{agencyId}` from an authorized environment, with
   `Authorization: Bearer <service token>` set securely and not logged. An
   allowed, currently verified domain returns `200` with the agency ID, exact
   domain, domain ID, `status: "verified"` and `sending: "enabled"`. Check that
   an unlisted agency is denied and that a missing token is denied. **Do not
   send an email to test domain health.** The app separately requires its
   existing agency approval for the exact From, display name, and Reply-to.

## Enforcement and revocation

The verifier accepts only the authenticated GET route for a configured agency.
It maps that agency to one fixed Resend UUID, issues only a GET for that UUID,
and returns no Resend credentials, DNS records, provider errors, addresses,
or invitation codes. Both sides check the agency/domain binding. There is no
account listing, generic proxy, delivery, or domain-management endpoint.

Every new approval, invitation, or reissue makes a fresh synchronous check.
Neither side caches a positive result. Deleted domains, disabled sending,
changed verification status, and lookup failures block a new grant or code
replacement once Resend reports the change. Revoking approval in Staff
management blocks invitations immediately; email operations can also remove
the agency binding and restart the verifier. To disable every binding, stop the
verifier or remove the app’s verification settings. A check cannot recall an
email already accepted by Resend or revoke an already-issued code. Disable
the specific staff account to invalidate its pending access code.

The communications dashboard reports configuration only; it is not an
account-wide health probe. If verification fails, check the matched bindings,
the allowlist, and the Resend domain status. Do not fall back to a full-access
key or run a trial send.
