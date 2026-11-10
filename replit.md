# Running on Replit

This imported app keeps its existing plain Node.js stack, SQLite database, and static pages. Node.js 22.13 or newer is required. There are no third-party packages to install.

Click Run to start the `Start application` workflow, which runs `HOST=0.0.0.0 PORT=5000 npm start`.

## Pages

- `/` or `/caseworker.html`: caseworker page (requires staff sign-in).
- `/signin.html`: staff sign-in.
- `/setup.html`: one-time agency owner setup, protected by a private Shell code.
- `/apply.html`: applicant page; staff must issue a one-time code for sample application 4826 from the caseworker screen.
- `/partner.html`: partner portal.
- `/rules.html`: cited rules.

## First owner account

New agency stores do not create a default staff account. In the project's private Shell, generate a one-time owner setup code:

```
node scripts/staff-admin.js setup-owner --agency synthetic-demo
```

Open `/setup.html` in the app preview. Enter the code, choose your username and display name, and set your own password. The new account becomes that agency's owner and administrator and is signed in. The code expires after 30 minutes, works once, and is replaced by a newly issued code. Only a hash is stored. Do not paste codes or passwords in chat, put them in URLs, or save them in source. Workflow logs never print credentials.

If you already have an administrator account from an earlier version, keep that account and its password:

```
node scripts/staff-admin.js assign-owner admin --agency synthetic-demo
```

Replace `admin` with your actual administrator username. This private Shell command designates an existing active administrator without resetting its password or changing records. Ownership is exclusive per agency; once established, setup is closed and cannot be used to replace the owner. The owner cannot be disabled. Normal administrator creation cannot grant ownership. For recovery, the private Shell's existing `reset USERNAME --agency AGENCY_ID` command still works.

For another configured agency, use its ID (for example `synthetic-alt`) and open that agency's hostname. The Replit preview selects `synthetic-demo`; its setup form cannot use another agency's code. Owner access never spans agency stores.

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
