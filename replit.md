# Running on Replit

This imported app keeps its existing plain Node.js stack, SQLite database, and static pages. Node.js 22.13 or newer is required. There are no third-party packages to install.

Click Run to start the `Start application` workflow, which runs `HOST=0.0.0.0 PORT=5000 npm start`.

## Pages

- `/` or `/caseworker.html`: caseworker page (requires staff sign-in).
- `/signin.html`: staff sign-in.
- `/apply.html`: applicant page; sample application number 4826.
- `/partner.html`: partner portal.
- `/rules.html`: cited rules.

## First staff sign-in

On first startup an `admin` account is created. In the project's private Shell, run:

```
node scripts/staff-admin.js reset admin
```

The command displays a new temporary password only in that Shell. Do not paste it in chat or save it in source. Sign in as `admin`, then choose a new password when prompted. Startup workflow logs do not print credentials.

## Storage and safety

The first start seeds fictional cases into `data/app.db`; uploads are in `data/uploads/`. The entire `data/` folder is ignored by Git. Keep this existing storage structure; do not migrate databases as part of setup.

Use synthetic data only. This setup is for development, not an agency production deployment. Applicant access still relies on a four-digit application number. Do not enter real household, income, health, or identity information.

Only loopback and the runtime-provided `REPLIT_DEV_DOMAIN` are accepted as request hosts. Cross-origin writes remain blocked. Staff sign-in, roles, password changes, and Secure/HttpOnly/SameSite=Strict cookies remain enabled. Replit preview framing is allowed only when the Replit development domain is present. If third-party cookies are blocked in the embedded preview, open the preview in a separate browser tab for staff sign-in.

No additional secrets or external services are required for the sample-data app. The existing `SESSION_SECRET` is not used by this app's database-backed authentication.

## Checks

Run `npm test` for the complete Node test suite. Local use outside Replit remains `npm start` on loopback port 3000.
