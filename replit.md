# Running on Replit

This imported app keeps its existing plain Node.js stack, SQLite database, and static pages. Node.js 22.13 or newer is required. There are no third-party packages to install.

Click Run to start the `Start application` workflow, which runs `HOST=0.0.0.0 PORT=5000 npm start`.

## Pages

- `/` or `/caseworker.html`: caseworker page (requires staff sign-in).
- `/signin.html`: staff sign-in.
- `/apply.html`: applicant page; staff must issue a one-time code for sample application 4826 from the caseworker screen.
- `/partner.html`: partner portal.
- `/rules.html`: cited rules.

## First staff sign-in

On first startup an `admin` account is created for each new synthetic agency store. In the project's private Shell, reset the default agency admin with:

```
node scripts/staff-admin.js reset admin
```

The command displays a new temporary password only in that Shell. Do not paste it in chat or save it in source. Sign in as `admin`, then choose a new password when prompted. Startup workflow logs do not print credentials.

For another configured agency, include its ID:

```
node scripts/staff-admin.js reset admin --agency synthetic-alt
```

## Agency routing, storage and safety

The first start seeds fictional cases into the default synthetic agency's SQLite database. Each configured agency uses a separate database and upload folder. The existing `data/app.db` stays assigned to `synthetic-demo`; other agencies use `data/agencies/<agencyId>/`. The entire `data/` folder is ignored by Git. Do not move or migrate the existing database as part of setup.

Tenant selection is based on an exact configured hostname. Local `localhost` and the Replit preview map to the default profile; the synthetic profile hostnames are also configured for local checks. The server ignores caller-supplied agency IDs and forwarded-host headers when selecting tenant data. See `docs/agency-tenancy.md` for the data layout and staff-admin commands.

Use synthetic data only. This setup is for development, not an agency production deployment. Applicant routes require an application number and a one-time code issued by staff after identity verification. Codes and sessions are application- and agency-scoped, separate from staff and consent sessions. Do not enter real household, income, health, or identity information.

Only explicitly configured agency hostnames, loopback aliases, and the runtime-provided `REPLIT_DEV_DOMAIN` are accepted as request hosts. Cross-origin writes remain blocked. Staff sign-in, roles, password changes, and Secure/HttpOnly/SameSite=Strict cookies remain enabled. Staff and partner identities are stored per agency database. Replit preview framing is allowed only when the Replit development domain is present. If third-party cookies are blocked in the embedded preview, open the preview in a separate browser tab for staff sign-in.

No additional secrets or external services are required for the sample-data app. The existing `SESSION_SECRET` is not used by this app's database-backed authentication.

## Post-merge setup

`.replit` points to `scripts/post-merge.sh`. The hook checks that Node's SQLite runtime is available and runs the isolated test suite before automatic workflow reconciliation. There are currently no third-party dependencies to install or assets to build. The hook never resets, reseeds, moves, or migrates agency stores; additive schema initialization remains part of application startup. Update the hook if future changes introduce dependency installation or a build step.

See `docs/agency-isolation.md` for the storage and identity boundary and the checks required before any production data or live adapter is used. `docs/agency-tenancy.md` describes the runtime layout and staff account commands. This remains a synthetic development app; do not add real agency records.

## Checks

Run `npm test` for the complete Node test suite. Local use outside Replit remains `npm start` on loopback port 3000.
