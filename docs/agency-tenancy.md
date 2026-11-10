# Agency tenancy and data boundaries

## Request routing

Each agency profile has a list of exact hostnames. The outer HTTP router maps the request's `Host` to one configured agency server; it does not accept an agency ID from a URL, query string, request body, cookie claim, or forwarded-host header. Unknown or malformed hosts receive a generic `421` response.

The Replit preview hostname and local `localhost`/`127.0.0.1` aliases map to the configured default synthetic agency. The two synthetic profiles can also be exercised at `synthetic-demo.localhost` and `synthetic-alt.localhost` in a local browser or with an explicit `Host` header in tests.

## Storage and identities

Each agency gets a different SQLite database and upload directory. The existing `DATA_DIRECTORY/app.db` and `DATA_DIRECTORY/uploads/` stay assigned to `legacyDataAgencyId` (`synthetic-demo`) so this change does not migrate or discard the existing development data. Other agency data is stored under `DATA_DIRECTORY/agencies/<agencyId>/`.

Staff users and sessions, applicant/person sessions, cases, income records, documents, decisions, partners, consents, partner records, and audit logs are all read from that request's agency database. Uploaded files use that agency's separate directory. The agency ID used in directory paths comes only from validated configuration.

To manage a non-default agency's staff accounts, select its configured ID in the private Shell, for example:

```sh
APP_AGENCY_ID=synthetic-alt node scripts/staff-admin.js list
APP_AGENCY_ID=synthetic-alt node scripts/staff-admin.js reset admin
```

The reset command displays a temporary password in the private Shell only; do not paste it into chat or source files.

## Branding

The session endpoints return only the configured display name and two validated hexadecimal brand colors. Pages apply colors through CSS custom properties; primary colors must meet a 4.5:1 contrast ratio with white text. No agency-provided value is inserted as HTML or CSS text without validation.

## Verification boundary and limitations

- Tenant selection is server-side hostname routing. `X-Forwarded-Host` and caller-supplied agency IDs are not used to select a database.
- Hostnames must be unique, explicit, lowercase DNS names without wildcards, ports, or paths.
- `GET /healthz` checks only the database selected by the requested configured hostname and returns no tenant data.
- Applicant income routes require a separate, application-scoped session obtained with a staff-issued one-time code. Codes and sessions are stored in the selected agency database, so coinciding application numbers do not allow cross-agency access. Staff must verify identity and deliver codes through an approved channel. Keep synthetic data only until the complete product has had agency security and operational review.
- The profiles are synthetic. There is no state IEE connection, no production data migration, and no production deployment authorization in this foundation.
