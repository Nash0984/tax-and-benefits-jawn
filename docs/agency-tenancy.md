# Agency tenancy and data boundaries

## Request routing

Each agency profile has a list of exact hostnames. The outer HTTP router maps the request's `Host` to a configured agency runtime. A shared dispatcher preserves separate database/upload services and exact-host scope for ordinary traffic; untrusted agency IDs, URL/query values, cookies, and forwarded headers cannot select a store. Unknown or malformed hosts receive a generic `421` response. Only the separate platform-owner role may issue a host-bound 15-minute audited grant that selects another configured agency for staff/admin endpoints. Public/applicant/person requests retain host scope. See `platform-owner.md`.

The Replit preview hostname and local loopback aliases are neutral entry hosts, not Maryland aliases. `defaultAgencyId` is null. A directory choice navigates to a validated configured agency hostname; it never selects a database through a body/query preference. Named `.localhost` hosts work locally only; public preview requires configured public agency hostnames for ordinary agency journeys. Unreachable destinations are explained rather than replaced by a fallback. Ten profiles represent distinct real-world jurisdictions using fictional agency brands:

| Demo agency | Jurisdiction | Local hostname | Stable internal ID |
| --- | --- | --- | --- |
| Maryland Benefits Network (Synthetic Demo) | Maryland (`MD`) | `maryland-demo.localhost` | `synthetic-demo` |
| Pennsylvania Benefits Network (Synthetic Demo) | Pennsylvania (`PA`) | `pennsylvania-demo.localhost` | `synthetic-alt` |
| Delaware Benefits Network (Synthetic Demo) | Delaware (`DE`) | `delaware-demo.localhost` | `delaware-demo` |
| District of Columbia Benefits Network (Synthetic Demo) | District of Columbia (`DC`) | `district-of-columbia-demo.localhost` | `district-of-columbia-demo` |
| Virginia Benefits Network (Synthetic Demo) | Virginia (`VA`) | `virginia-demo.localhost` | `virginia-demo` |
| California Benefits Network (Synthetic Demo) | California (`CA`) | `california-demo.localhost` | `california-demo` |
| Connecticut Benefits Network (Synthetic Demo) | Connecticut (`CT`) | `connecticut-demo.localhost` | `connecticut-demo` |
| Massachusetts Benefits Network (Synthetic Demo) | Massachusetts (`MA`) | `massachusetts-demo.localhost` | `massachusetts-demo` |
| Washington Benefits Network (Synthetic Demo) | Washington (`WA`) | `washington-demo.localhost` | `washington-demo` |
| Oregon Benefits Network (Synthetic Demo) | Oregon (`OR`) | `oregon-demo.localhost` | `oregon-demo` |

The old `synthetic-demo.localhost` and `synthetic-alt.localhost` aliases remain supported. The network demonstrates loading fictional records into isolated agency databases; these names do not identify government clients or imply government affiliation. Existing IDs and storage locations are retained to preserve records, account links, and audit chains.

All ten profiles explicitly use `environment: synthetic` and the synthetic SNAP adapter. Their state codes enforce jurisdiction scope, and their shared federal financial bindings select the existing 48-states/DC package. Separately versioned, source-checked state income tables are loaded into each agency's own database and applied by date. These do not establish complete state policy coverage. See [dated jurisdiction rules](jurisdiction-demo-rules.md) for exact scope and safeguards. Retention must be separately approved; a historical `US`-scoped policy is not silently converted to state approval. Medicaid stays disabled. No real support numbers, inbound destination bindings, or live messaging are enabled.

## Storage and identities

Each agency gets a different SQLite database and upload directory. The existing `DATA_DIRECTORY/app.db` and `DATA_DIRECTORY/uploads/` stay assigned to `legacyDataAgencyId` (`synthetic-demo`) so this change does not migrate or discard the existing development data. Other agency data is stored under `DATA_DIRECTORY/agencies/<agencyId>/`.

Staff users and sessions, applicant/person sessions, cases, income records, documents, decisions, partners, consents, partner records, and audit logs are all read from that request's agency database. Uploaded files use that agency's separate directory. The agency ID used in directory paths comes only from validated configuration.

For routine staff administration, sign in as the agency owner or an active administrator on that agency's configured hostname and open `/staff-management.html` from the caseworker header. Grants, listings, emailed invitations, and enable/disable controls use only the hostname-selected agency store. Identity remains in Clerk; roles, ownership, and disabled state remain local. Invitation codes expire after 30 minutes, are bound to the verified primary Clerk email, and are sent only through Resend after an administrator confirms the recipient. The app stores a code-keyed HMAC rather than the email address; never put the address or code in logs or URLs.

The private Shell remains available for initial provisioning and recovery. Select the agency's configured ID, for example:

```sh
APP_AGENCY_ID=synthetic-alt node scripts/staff-admin.js list
```

Use the agency staff-management screen to issue or resend invitation emails. Clerk-managed account linking is not exposed through a command that prints one-time access codes. Legacy password-reset commands do not change Clerk credentials.

## Branding

The session endpoints return the configured display name, jurisdiction code, synthetic environment marker, and two validated hexadecimal brand colors. Pages apply colors through CSS custom properties; primary colors must meet a 4.5:1 contrast ratio with white text. Synthetic workspaces display a network-demo disclaimer. No agency-provided value is inserted as HTML or CSS text without validation.

## Verification boundary and limitations

- Ordinary tenant selection is server-side hostname routing. `X-Forwarded-Host` and untrusted agency IDs cannot select a database; only validated platform-owner grants may override staff scope.
- Hostnames must be unique, explicit, lowercase DNS names without wildcards, ports, or paths.
- `GET /healthz` checks the host-selected agency database (or central platform database on a neutral host) and returns no tenant data.
- Applicant income routes require a separate, application-scoped session obtained with a staff-issued one-time code. Codes and sessions are stored in the selected agency database, so coinciding application numbers do not allow cross-agency access. Staff must verify identity and deliver codes through an approved channel. Keep synthetic data only until the complete product has had agency security and operational review.
- The profiles are synthetic. There is no state IEE connection, no production data migration, and no production deployment authorization in this foundation.
