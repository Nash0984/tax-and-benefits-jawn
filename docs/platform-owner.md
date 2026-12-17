# Audited platform owner

This is a separate application role from agency ownership. Clerk supplies the verified identity; the private platform database, not Clerk metadata or browser input, grants the role. The initial owner may add existing Clerk identities, up to three active owner accounts total.

## Claim the first owner

1. In the **private Shell of the target environment**, run:

   ```sh
   node scripts/platform-owner.js setup-owner
   ```

2. Sign in with your own Clerk identity at `/sign-in`. Open `/platform-owner.html`.
3. Enter the one-time setup code. It expires after 30 minutes; issuing another replaces it.

The code is a credential. Never paste it into chat, source, a URL, or a shared terminal. Only its hash is stored. The HTTP application cannot issue setup codes. Public Clerk signup never grants ownership. An existing agency staff identity can claim platform ownership with the separate private code without replacing its existing account.

Once claimed, setup closes. Only the initial owner can add or remove additional platform-owner accounts. Agency APIs cannot change the platform-owner roster. Clerk still controls authentication and account recovery; this role is not a bypass for a lost or disabled Clerk identity.

## Use the console

The console opens on **Overview**. It checks that every agency data store answers, that a SNAP rule file covers today's date, and that Clerk staff sign-in is configured. It also lists agencies that have no agency owner yet, with the `node scripts/staff-admin.js setup-owner --agency <agency ID>` command to run in the private Shell. The Overview only reads; it changes no data and grants no access.

The console lists configured agencies and their agency-owner setup status. Select an agency to open its casework. The selection:

- is checked against the verified platform-owner identity and configured agency list;
- uses a host-only, Secure, HttpOnly, SameSite=Strict cookie containing the selected agency identifier;
- remains selected until the owner clears it or signs out;
- opens casework under the distinct platform-owner identity, with a visible context banner;
- does not create or modify an agency staff account or grant agency-administrator permissions.

The agency identifier is context, not a credential. Every casework request rechecks the platform-owner identity, applies the selected agency's data boundary, and records the request in the platform and agency audit logs. The owner can clear the context from the banner or console. Agency/provider settings do not determine the global owner role.

### Contact-center provider preferences

The owner console lists reusable channel options and reports their application-level connection status, provider channel coverage, app-adapter readiness, and whether the existing contact-center workflow is enabled. The owner may save a platform-wide default provider preference for each channel. Changes persist in the Neon PostgreSQL platform database and are recorded in the platform audit log.

These defaults are configuration preferences only. They do not add provider credentials, connect a Replit MCP to application code, create an adapter, activate external delivery, or authorize an agency to contact people. The app cannot inspect Replit's assistant-only MCP connection state from its runtime; the report distinguishes that from application API status. Tenant-specific consent, retention, sender/caller identity, and operations approvals remain independent and disabled by default.

## Isolation and accountability

Ordinary staff, applicants, persons, and partners retain exact-host routing and separate agency stores. A platform owner can select a configured agency only for casework, and the server revalidates that context on every request. Public, applicant, person, and partner endpoints do not use the owner context. An arbitrary agency ID, forwarded header, Clerk metadata claim, or cookie without a verified owner identity cannot select a store.

Platform owners do not have shadow rows in agency staff tables. Agency staff membership, assignments, owner status, invitations, and administrator permissions remain unchanged.

Owner selection and casework requests are hash-chain audited centrally; casework requests are also recorded in the selected agency. Events carry the platform-owner actor, agency, request identifier, route template, method, status, and numeric case/document targets where applicable—never setup codes, raw query values, payloads, or Clerk IDs. Audit failure blocks owner casework. Existing consent, program, decision, and agency-owner safety checks still apply: the role is not permission to evade statutory safeguards.

## Data and operations

Neon PostgreSQL holds the platform-owner roster, hashed setup proofs, rule-source and authority review state, provider preferences, and platform audit events. Agency case records remain in their own agency stores. The health check includes PostgreSQL connectivity.

### Recovery through Neon

The app does not create platform database backups or restore SQLite files. Recover the platform database with Neon's point-in-time branch restore tools and follow [Neon's branch restore guidance](https://neon.com/docs/postgres/backup-restore/branch-restore).

1. Use Neon's read-only historical query tools to identify the required recovery point before restoring anything.
2. Restore that point to a separate recovery branch first. Inspect the platform tables, audit history, and application behavior there.
3. Only after that review, choose whether to replace the live branch. A restore changes the branch's full database state, not just platform-owner tables. Neon creates a backup branch before an in-place restore.
4. Validate the recovered app and audit chain before resuming production traffic. Keep environment-specific database connections in the workspace secrets interface; never copy them into chat or source.

Do not use a recovery point to remove one bad row: make a single-row correction through an audited data operation instead. A branch restore can also roll back unrelated data and audit events.

Before production, verify real Clerk sign-in/recovery and the appropriate MFA policy, retention, monitoring, backup restoration, audit export/independent chain anchoring, and agency-approved support-access procedures. Hash-chained local logs alone are not a legal-compliance certification or protection against a trusted database operator truncating the log.

## Checks

- `node --test tests/platformOwner.test.js`
- `node --test tests/platformDatabaseInitialization.test.js` (current platform schema and idempotent registry seed)
- `node --test tests/platformRecovery.test.js` (confirms recovery is delegated to Neon rather than an app-managed SQLite backup)
- `node scripts/check-platform-owner-browser.js` (isolated stores and a test-only Clerk identity/SDK boundary; does not test live Clerk sign-in)
