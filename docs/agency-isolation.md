# Agency isolation

## Current state

No agency workspace is configured in this project. Startup opens the platform-control database only. The former agency case stores, test referral stores, empty upload directories, and their cleared practice records were removed. The platform-control database remains at `data/platform.db`.

The owner console cannot create an agency or provision its store yet. The application must not imply that a configured agency, agency staff account, or case exists.

## Selected product boundary

The platform owner is a platform-wide role, not an agency and not an agency administrator. One registry contains every configured agency under the same agency model. Each configured agency has its own isolated data store, separate from the platform-control store and other agencies.

Agency identity, staff membership, program authorization, and jurisdiction policy are separate controls. Hostname or other tenant selection identifies the requested workspace; it does not grant permission. Every protected operation must still verify the signed-in identity, current agency membership, and program authorization on the server. Platform-owner access to agency casework remains a separately authenticated and audited context; it does not create agency membership.

## Storage and deployment limits

The isolated-store model is the approved product boundary. The current local SQLite setup does not establish an independently secured production database or authorize protected data. No production database provider, tenant provisioning workflow, backup service, or production data migration has been implemented or approved.

Before accepting protected records, verify the selected production database, encryption, least-privilege access, trusted ingress, backup and restore, audit retention, deletion/export handling, and agency-approved operations. Keep development data fictional and isolated.

## Verification

The runtime starts with zero configured agencies and does not create agency stores. The single agency registry and its provisioning path are not implemented yet. Automated tenant tests use in-memory stores and explicit fixtures; those tests verify application behavior but do not establish production isolation. The former fixed profile files are still referenced by some tests, scripts, and historical documentation and remain cleanup work, not runtime onboarding.

Until agency registration, isolated-store provisioning, and runtime activation are implemented, agency-specific routes are unavailable. Do not use old agency IDs with recovery, staff administration, messaging, or policy commands.
