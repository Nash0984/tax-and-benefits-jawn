# Audited platform owner

This is a separate application role above agency ownership. Clerk supplies the verified identity; the private platform database, not Clerk metadata or browser input, grants the role. One owner may be established per installation.

## Claim the first owner

1. In the **private Shell of the target environment**, run:

   ```sh
   node scripts/platform-owner.js setup-owner
   ```

2. Sign in with your own Clerk identity at `/sign-in`. Open `/platform-owner.html`.
3. Enter the one-time setup code. It expires after 30 minutes; issuing another replaces it.

The code is a credential. Never paste it into chat, source, a URL, or a shared terminal. Only its hash is stored. The HTTP application cannot issue setup codes. Public Clerk signup never grants ownership. An existing agency staff identity can claim platform ownership with the separate private code without replacing its existing account.

Once claimed, setup closes. No agency API can disable, demote, transfer, or relink the platform owner. Clerk still controls authentication and account recovery; this role is not a bypass for a lost or disabled Clerk identity. There is deliberately no public ownership-transfer endpoint.

## Use the console

The console opens on **Overview**. It checks that every agency data store answers, that a SNAP rule file covers today's date, and that Clerk staff sign-in is configured. It also lists agencies that have no agency owner yet, with the `node scripts/staff-admin.js setup-owner --agency <agency ID>` command to run in the private Shell. The Overview only reads; it changes no data and grants no access.

The console lists configured agencies and their agency-owner setup status. Choose an agency and a listed operational reason to enter its workspace. Each grant:

- lasts **15 minutes**, without sliding renewal;
- is bound to the verified platform-owner identity and the exact entry hostname;
- uses a random, host-only, Secure, HttpOnly, SameSite=Strict cookie, with only a hash persisted;
- is invalidated when access on that hostname is replaced or explicitly ended;
- exposes the selected agency's normal staff/admin screens with a visible access banner.

Console access does not require an active agency staff grant. The owner can return to the console and request access again after expiry. Agency/provider settings do not determine the global owner role.

### Contact-center provider preferences

The owner console lists reusable channel options and reports their application-level connection status, provider channel coverage, app-adapter readiness, and whether the existing contact-center workflow is enabled. The owner may save a platform-wide default provider preference for each channel. Changes persist in `DATA_DIRECTORY/platform.db` and are recorded in the platform audit log.

These defaults are configuration preferences only. They do not add provider credentials, connect a Replit MCP to application code, create an adapter, activate external delivery, or authorize an agency to contact people. The app cannot inspect Replit's assistant-only MCP connection state from its runtime; the report distinguishes that from application API status. Tenant-specific consent, retention, sender/caller identity, and operations approvals remain independent and disabled by default.

## Isolation and accountability

Ordinary staff, applicants, persons, and partners retain exact-host routing and separate SQLite/upload stores. The sole exception is a protected staff request carrying a server-validated platform access grant. Only that grant can select another configured agency on the current host. Public/applicant/person endpoints never use this override. An arbitrary agency ID, forwarded header, Clerk metadata claim, or stolen cookie from another identity cannot select a store.

An agency-local internal membership gives existing services a stable numeric actor ID. It has no usable password or Clerk link, is hidden from routine grant listings and assignment choices, and cannot be edited, disabled, reset, promoted to agency owner, or linked through agency administration. It does not count as an available agency administrator for last-admin protection. Existing agency accounts and ownership remain unchanged.

Entries and protected request attempts/outcomes are hash-chain audited both centrally and in the selected agency. Events carry a stable platform-owner actor, access ID, agency, enumerated reason, request ID, route template, method, status, and numeric case/document targets where applicable—never setup codes, access tokens, raw query values, payloads, or Clerk IDs. Audit failure blocks elevated operations. Existing consent, program, decision, and agency-owner safety checks still apply: the role is not permission to evade statutory safeguards.

## Data and operations

`DATA_DIRECTORY/platform.db` holds only the pseudonymous Clerk binding, hashed credentials, temporary grants, and platform audit events. It uses file mode 0600 and remains outside source control. Household, income, and medical records remain in agency stores. The existing health check includes platform-store connectivity.

The platform store is separate from agency backups. It now has a dedicated encrypted and signed recovery package. Use a target-specific private profile, encryption/signing keys, and identity-realm label. Environment, installation ID, pinned owner fingerprint, and key fingerprints must all match; a human-readable realm label alone is not proof of an identity-provider environment.

### Private recovery procedure

Run these commands in the **private Shell for the target environment**. Recovery-key commands prompt twice for a passphrase without echoing it. Use at least 20 characters, keep the passphrase in your approved password manager, and never place it in a command argument or environment variable.

```sh
# Generate encrypted private keys; store the directory outside the app workspace and Git.
node scripts/platform-owner.js recovery-keygen --directory /secure/platform-recovery-keys

# Create a one-time target profile after claiming the platform-owner account.
node scripts/platform-owner.js recovery-init \
  --profile /secure/platform-recovery-profile.json \
  --environment development \
  --identity-realm clerk-development-instance \
  --key-directory /secure/platform-recovery-keys

# Create an encrypted, signed, SQLite-consistent snapshot.
node scripts/platform-owner.js recovery-backup \
  --profile /secure/platform-recovery-profile.json \
  --key-directory /secure/platform-recovery-keys \
  --output /secure/encrypted-backups/platform-YYYY-MM-DD.pbak

# Stop every process using the target DATA_DIRECTORY before replacing the store.
node scripts/platform-owner.js recovery-restore \
  --profile /secure/platform-recovery-profile.json \
  --key-directory /secure/platform-recovery-keys \
  --from /secure/encrypted-backups/platform-YYYY-MM-DD.pbak \
  --confirm-stopped
```

Use separate profiles and recovery keys for development, staging, and production. Never copy development recovery configuration into production. Keep the profile and key directory **independent from the backup**, on encrypted, access-restricted storage, with a separately stored profile/key copy for disaster recovery. Keep files mode 0600, the private-key directory mode 0700, and the passphrase separate from the keys. Do not check in, upload publicly, or print private keys, profile files, backup contents, owner IDs, or passphrases. The `.pbak` content is encrypted with AES-256-GCM and an RSA-OAEP wrapped random key, and signed with Ed25519. The private key files are separately passphrase-encrypted. Backups are written as new files, not overwritten.

Backup creation uses `VACUUM INTO` to capture SQLite consistently, including committed WAL records, without copying the live database sidecars. Restore refuses unless `--confirm-stopped` is given. That flag is an operator confirmation; it cannot detect every process that may hold the store open, so stop the app and scheduled/background processes first. Restore verifies the signature, authenticated encryption, SQLite integrity, foreign keys, audit chain, environment/install/realm/key profile, and the pinned Clerk identity fingerprint before replacing only `DATA_DIRECTORY/platform.db` and its SQLite sidecars. If the target database is unreadable, `--accept-damaged-target` is additionally required. A readable store linked to a different owner is always rejected, even with that option. Restore appends an audit event and revokes all included access grants and unused setup codes. Agency databases/uploads are not copied or changed. Existing setup-owner/agency recovery commands are separate.

The target profile is created once and must not be overwritten. Retain it independently: after losing the app data directory, restore requires that profile and the encrypted-key recovery material. A recovery returns to the selected backup point; subsequent audit entries need their own retained copy if they must remain available. Nothing here publishes the app or authorizes handling real applicant data.

Before production, verify real Clerk sign-in/recovery and the appropriate MFA policy, retention, monitoring, backup restoration, audit export/independent chain anchoring, and agency-approved support-access procedures. Hash-chained local logs alone are not a legal-compliance certification or protection against a trusted database operator truncating the log.

## Checks

- `node --test tests/platformOwner.test.js`
- `node --test tests/platformRecovery.test.js` (isolated synthetic stores, including SQLite WAL, cross-environment rejection, tamper rejection, damaged-store safeguards, owner/audit restart, and agency isolation)
- `node scripts/check-platform-owner-browser.js` (isolated synthetic stores and a test-only Clerk identity/SDK boundary; does not test live Clerk sign-in)
