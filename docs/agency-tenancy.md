# Agency tenancy and data boundaries

## Current runtime

The project has no clients or configured agency workspaces yet. This describes the current product stage, not the existence of agencies that administer public programs. Trace real agency names and administrative relationships from program and jurisdiction authority material; do not treat those names as client records or look for a separate signup marker.

Startup opens the Neon PostgreSQL platform-control store only; it does not load the former fixed agency profiles or open local agency files. Neutral entry and the public program directory remain available. Agency-specific sign-in, application, partner, and casework routes have no configured agency workspace to serve.

The old local agency stores and empty upload directories were removed after their practice records had been cleared. The platform-control store is in Neon, not `data/platform.db`. Do not recreate per-jurisdiction local profiles or default agency stores.

## Approved storage boundary

The platform needs one agency registry for actual agency identities and their program/jurisdiction administrative relationships. If an agency later needs an application workspace, configure and provision it on that same agency record rather than maintaining a second registry of signed-up agencies. Each configured agency receives its own isolated data store, separate from the platform-control store and from every other agency. The platform-control store uses Neon PostgreSQL; agency data stores remain separate and use the current SQLite implementation. That implementation does not establish an approved production data workflow. Tenant provisioning, protected-data authorization, and agency backup operations must be addressed before protected records are accepted.

Agency identity, staff membership, program access, and jurisdiction policy are distinct. A jurisdiction or program identifier does not grant agency access. Platform-owner agency context is separately authenticated and audited; it does not create agency membership or administrator permissions. See [platform-owner access](platform-owner.md).

## Routing and provisioning still to implement

The current router supports exact configured agency hostnames and a neutral entry host. Request input, cookies, and forwarding headers never grant data access. The single agency registry, store provisioning, and runtime activation path are not yet implemented; the owner console therefore cannot configure an agency workspace today.

Until that provisioning path exists, no agency host is active and no agency-specific journey should be presented as available. Before protected data is accepted, verify the production storage provider, ingress, authentication, authorization, backups, recovery, audit retention, and the agency's approved operating requirements.

## Remaining cleanup

Some operational scripts, tests, and historical reports still reference the former static profile files. They are not runtime onboarding evidence and must be reviewed as the registry and provisioning workflow replace those references. The current code does not establish a live authority connection or authorize production data.
