# Agency tenancy and data boundaries

## Current runtime

The application currently has no configured agency workspaces. Startup opens the platform-control SQLite store only; it does not load the former fixed agency profiles or open their local agency files. Neutral entry and the public program directory remain available. Agency-specific sign-in, application, partner, and casework routes have no configured tenant to serve.

The old local agency stores and empty upload directories were removed after their practice records had been cleared. `data/platform.db` remains the platform-control store. Do not recreate per-jurisdiction local profiles or default agency stores.

## Approved storage boundary

The platform owner will configure agencies through one registry, and every agency will use the same registry model. Each configured agency receives its own isolated data store, separate from the platform-control store and from every other agency. The registry does not combine agency data stores. This is a product boundary, not a claim that the current local SQLite setup is an independent production security boundary. No production database provider or production-data authorization is established here.

Agency identity, staff membership, program access, and jurisdiction policy are distinct. A jurisdiction or program identifier does not grant agency access. Platform-owner agency context is separately authenticated and audited; it does not create agency membership or administrator permissions. See [platform-owner access](platform-owner.md).

## Routing and provisioning still to implement

The current router supports exact configured agency hostnames and a neutral entry host. Request input, cookies, and forwarding headers never grant data access. The single agency registry, store provisioning, and runtime activation path are not yet implemented; the owner console therefore cannot create an agency today.

Until that provisioning path exists, no agency host is active and no agency-specific journey should be presented as available. Before protected data is accepted, verify the production storage provider, ingress, authentication, authorization, backups, recovery, audit retention, and the agency's approved operating requirements.

## Remaining cleanup

Some operational scripts, tests, and historical reports still reference the former static profile files. They are not runtime onboarding evidence and must be reviewed as the registry and provisioning workflow replace those references. The current code does not establish a live authority connection or authorize production data.
