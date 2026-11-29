# Architecture layer map (draft)

Status: 2026-11-29. Built from a static count of imports in `src/` at commit 42f3bcf, plus a read of the folder layout. Nothing was run. It is the map that the layer by layer reviews will use, tested against the standard in `CLAUDE.md`.

## Scale

- `src/`: 161 files and 25,454 lines in 23 modules, plus two root files: `start.js` (starts the app) and `errors.js` (shared error type).
- `public/`: 24 HTML pages with plain JavaScript. `frontend/`: a React bundle for sign-in, the resident workspace, the benefit interview and partner access.
- `tests/`: 110 files. `scripts/`: 50 files.

## Proposed layers

| Layer | Modules (lines) | Role | Question for its review |
| --- | --- | --- | --- |
| L0 Composition | `start.js`, `server/createServer.js` (1,478 of the server module's 3,291) | Wires the app and its routes | Is the wiring thin, or does it hold decisions? |
| L1 Delivery | `server` routes, `public`, `frontend`, `mcp` (780) | HTTP, pages, rules tools | Does every route guard come from one place? Are pages accessible? |
| L2 Identity and tenancy | `auth` (762), `tenancy` (287), `platform` (1,792), `branding` (247), server gateway | Who may act, for which agency | Sign-in, roles, tenant routing, platform owner access |
| L3 Workflows | `programs` (3,638), `support` (1,249), `messaging` (1,108), `partners` (884), `resident` (803), `applications` (794), `referrals` (677), `cases` (578) | Cases, renewals, notices, contact, referrals | Does each step name its human decision maker and its audit event? |
| L4 Decision core | `rules` (3,859), `eligibility` (1,259), `calculation` (1,029) | Cited, dated rules and calculation | Cite or refuse, program separation, the solver check |
| L5 Evidence and AI | `income` (405), `documents` (56), `ai` (912) | Income sources, files, model use | Can a model output change a decision? |
| L6 Persistence and audit | `database` (679), `audit` (134), `identifiers` (9) | Storage, hash-chained log | Covered in the data layer review |

## What the imports show

1. 18 of the 23 modules sit in one import cycle. Only `audit`, `documents`, `identifiers`, `income` and `tenancy` are outside it.
2. There are 12 mutual pairs: auth and database, database and each of eligibility, partners, programs, resident, rules and support, eligibility and rules, programs and rules, and each of partners, programs and rules with server.
3. Persistence points upward. `database/openDatabase.js` imports schema code from 8 files in 7 feature modules, and those modules import the database module back.
4. Feature modules reach into `server`: rules, programs and partners import from it (4 imports).
5. The decision core is not isolated. `rules` imports `ai` (4 imports), `income` (5), `partners` (5), `programs` (2) and `server` (1). `ai` imports `income`.
6. The server module imports 19 other modules. `createServer.js` alone is 45 percent of its lines.

Why it matters:
- **Change risk:** a change in one module can ripple through 18 others.
- **Extraction:** the strategy asks for standalone products, which needs clean boundaries.
- **Rules separation:** the claim that rules stay separate from AI and partner data needs the decision path checked, because `rules` imports both.

Limits: this is a count at module level. Many of these imports may be schema or helper code that is harmless. File level cycles were not checked, and no import was shown to cause a defect.

## Review order and what each checks

1. **L4 Decision core.** The decision path from input to result: does any model output or partner record reach it without a person's approval, do SNAP and Medicaid share an adapter, and is each rule dated and cited? Standards: `docs/engineering/rules-engine-standards.md`, OMB M-25-21 for AI use.
2. **L5 and L3.** Model routing, income sources, documents and the case workflows, against the "AI explains, a person decides" rule and the data boundary rules.
3. **L1 and L2.** Route guards, tenant routing, platform owner access and accessibility against WCAG 2.2 AA.
4. **L0 and the cycles.** The wiring and the import cycles, with a ranked list of the cheapest cuts. A likely first cut is moving each feature's schema out of `database` and moving the helpers that feature modules take from `server`.

## Not established by this page

Runtime behavior, whether any cycle causes a defect, and whether the layers match how the team thinks about the product.
