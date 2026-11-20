# Public entry and existing design audit

Recorded: 2026-11-19.

## Finding

The current Replit preview reaches the public home page for signed-out visitors.
The explicit sign-in route renders Clerk sign-in after the provider loads. A
signed-in visitor stays at `/` but sees the authenticated agency-entry screen.
That behavior matches the server and client routing contract; no route correction
is indicated.

## Owner-provided screenshots

The supplied images `attached_assets/Screenshot_20261118-220626_1795057624782.png`
and `attached_assets/Screenshot_20261118-220236_1795057624798.png` show rendered
content that matches `public/home.html`: the hero heading and actions, the
“Start where you are” paths, agency chooser, and community-partner section.
The displayed JAWN name is consistent with `public/home.js` applying the
session's agency name to the header. The cropped browser chrome does not expose
a path, so these images confirm page content, not the exact URL.

## Current-host browser observations

Checked 2026-11-19 in Chromium against the current Replit development host
(`$REPLIT_DEV_DOMAIN`), using the existing public-entry browser check and a
separate session with a provisioned synthetic Clerk development account:

| Visit | Observed result |
| --- | --- |
| Signed-out `GET /` | Public landing page, with the hero and agency selector populated. No authenticated agency-entry screen was shown. |
| Signed-out `GET /sign-in` | Clerk's “Sign in to your account” form appeared after Clerk finished loading, with email/password fields, Google option, and the shared-preview one-time development-code option. |
| Signed-in `GET /` | URL remained `/`; the authenticated app showed `WorkspaceEntry` (“Your agency services”), the signed-in identity, and agency-specific entry actions. |

The public handoff check also passed its responsive, resident-handoff, and
staff-entry assertions. This was a development-preview check with a synthetic
identity; it did not submit a real password, Google sign-in, recovery request,
or production login.

These observations agree with the implementation:

- `src/server/clerkGateway.js` lets anonymous `/` requests reach the public
  router and serves the authentication app shell for `/sign-in` and authenticated
  `/` requests.
- `frontend/staffAuth.jsx` maps `/sign-in` to Clerk's sign-in form and `/` to
  `WorkspaceEntry`.
- `frontend/WorkspaceEntry.jsx` renders the signed-in agency and role entry.
- `tests/workspaceEntry.test.js` checks anonymous root access and the signed-in
  root shell. `scripts/check-public-entry-browser.js` exercises anonymous entry
  and public-to-resident/staff handoffs.

## Local design inventory

| Material | Audience and status | Evidence and coverage |
| --- | --- | --- |
| `public/home.html`, `public/home.js`, and the public directory | Public; live | The current home route and its links are implemented and reachable. The supplied screenshots match the rendered content. |
| Routes in `config/ui-screens.json` and `public/` / `frontend/` | Residents, partners, agency staff and administrators, and platform owners; live with role- and route-specific access | The maintained route map is in `docs/engineering/navigation-and-casework.md`. The 2026-11-19 reachability run found 19 HTML entries, 53 JavaScript modules, and 301 renderer candidates; no missing local scripts, disconnected modules, or unreferenced renderer candidates. It is static reachability evidence, not proof every role/data state was exercised. |
| `public/signin.html` and `public/setup.html` | Local-password sign-in/setup; intentionally shadowed in Clerk mode, not active routes | The Clerk gateway serves the Clerk app shell for `/sign-in` and `/setup.html`; the maintained navigation inventory documents the local pages as shadowed. This is not evidence of a missing sign-in implementation. |
| `project/Main.dc.html` and `project/Applicant.dc.html` | Caseworker and applicant; interactive local canvas prototypes, not application routes | `project/canvas.json` identifies them as two prototype boards. The reachability inventory places both outside application UI files. Their titles describe income review and applicant income sharing; current runtime workflows have their own live routes. |
| `docs/brand/review.template.html`, `docs/brand/`, and generated brand review files | Brand reviewers; standalone review material, not application routes | `docs/brand/README.md` marks the kit proposed and awaiting owner review; `docs/brand/history.md` says no direction is approved. The historical sheets and review package are references, not deployed screens. |
| `generated-artifacts/design-*` captures and `design-browser-gallery.html` | Review evidence; generated, not source screens | The local folder contained 164 matching design JPEGs at audit time, alongside generated comparisons and a gallery. These captures do not establish route coverage or approval. |
| The two supplied screenshots | Owner-provided visual evidence; not source code or approval records | They show the public page content noted above, but their cropped address bar does not identify a path. |

The repository-wide report and design-output lineage is now recorded in the
[design artifact inventory](design-artifact-inventory.md). The retained gallery
is stale relative to the current 28-route manifest: five current route captures
are absent, and the gallery does not include its existing 768-pixel evidence.
Do not use the older gallery as proof of current all-screen or tablet coverage.

## Approval and history

The 2026-11-17 entry in `docs/brand/application-design-review-2026-11-20.md` records the
owner's direction that the current redesign is an acceptable starting point,
subject to government-service usability scrutiny; it also says implementation
is paused while inspiration is gathered. This is a direction, not approval of
every screen or a brand rollout. No separate explicit approval record for the
public home page or another local candidate design was found in the reviewed
project records. The screenshots establish that the page rendered, not that its
design was approved.

Git history shows the current home page source arriving on 2026-11-17 in the
plain-language navigation change. Its presence and Git author metadata do not
establish owner approval.

After this audit, on 2026-11-19, the owner decided that the current public home
page needs a separately scoped revision and is not an accepted baseline. This
records the need to scope future work; it does not authorize page changes or
brand application. The decision is recorded in
[`application-design-review-2026-11-20.md`](../brand/application-design-review-2026-11-20.md).

## Reuse-first next steps

1. Keep the current public home page as the working entry point; the current-host
   browser check did not reproduce a broken root route.
2. Reuse the live applicant and caseworker workflows as the runtime source of
   truth. Treat the canvas pages as design references, not unfinished routes;
   the local route inventory found no missing wiring to fix.
3. Do not purchase or add a design service, dependency, or new brand direction
   for this work. Task 122 is now merged; use its [provisional source map](../brand/sources.json)
   and [release-copy record](../brand/distribution-record.json) for connected
   source findings. Those records still call for reconciliation before brand
   approval or application rollout. This audit did not repeat that source scan.

No new design direction, redesign, paid service, dependency, or connected-service
change was made for this audit.
