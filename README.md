# Income verification tool

A local tool for checking a household's income and deciding a SNAP benefit. A caseworker page shows the income on file, the benefit calculation step by step with the regulation behind each step, and a decision bar that refuses any amount that does not match the calculation. An applicant page lets a household show its income by an instant check or by uploading pay stubs. Every action goes into a tamper-evident audit log.

It runs on one computer with no installs beyond Node. All people, employers and cases in the sample data are made up.

## Run it

You need Node 22.13 or newer. Check with `node --version` in a terminal.

```
npm start
```

Then open:

- Caseworker page: http://localhost:3000/caseworker.html
- Applicant page: http://localhost:3000/apply.html (try application number 4826)

The first start creates a `data` folder with the database and uploaded files, and loads six sample cases. To start over, stop the tool and delete the `data` folder. To use another port, set `PORT` (for example `PORT=3100 npm start`).

The tool only answers on this computer. It has no sign-in, so do not use real client information until sign-in and roles are added.

## Try it

1. On the applicant page, use application 4826, choose "Check my income for me", and send.
2. On the caseworker page, open the Ford household. The calculation appears, and each step opens to show its rule and citation.
3. Type a wrong amount and press "Approve and save". The server refuses it and says what the rules give.
4. Approve the right amount. Check the case history, then use "Check audit log" at the top.
5. Open the Brooks or Diaz household. These came with pay statements. Enter the amount on the statement to confirm the income.

## How it works

- `rules/` holds each fiscal year's SNAP limits, deductions and allotments as dated data, with sources and regulation citations. The tool picks the rule file whose dates contain the application date. To add a year, copy a file, change the numbers and dates, and run `npm test`.
- `src/calculation/` holds the calculation. It takes household facts and a rule set and returns the benefit and every step. It has no database or web code, so it is tested alone.
- `src/cases/` and `src/applications/` hold the actions a caseworker and an applicant can take. The server recomputes every calculation. It never trusts an amount from the browser.
- `src/audit/` keeps an append-only log where each row includes the hash of the row before it. Changing or deleting a row in the middle breaks the chain, and "Check audit log" finds it.
- `src/income/employerRecordSource.js` is where a real income data source plugs in. It reads `sample/employer-records.json` today.
- `public/` holds the two pages. They are plain JavaScript with no outside files.
- `agency-options.json` sets the agency name, the caseworker name and the help phone number shown on the pages.

## What the calculation covers

Earned and other income, the earned income and standard deductions, medical costs for elderly or disabled members, dependent care, excess shelter costs with the cap, the gross and net income tests, categorical eligibility, the 30 percent household share, the first-month rules, and the minimum benefit. Figures come from the FNS cost-of-living memos for fiscal years 2026 and 2027 (48 states and the District of Columbia). Citations are to 7 CFR 273.2, 273.9 and 273.10.

It does not cover the homeless shelter deduction, child support payments, utility allowance rules, destitute households, households of 18 or more, Alaska, Hawaii, Guam or the Virgin Islands, expedited service, work rules, or other programs. Whole dollars only.

## Test it

```
npm test
```

52 tests cover the calculation (each expected value was worked out by hand from the tables and regulations), rule file checks, every decision path, the audit chain, uploads, and request safety.

## Not built yet

- Sign-in, roles and a supervisor who can approve a different amount. Today "Send to supervisor" locks the case until someone returns it.
- A real income data source and the connection to an agency's case system.
- Notices, appeal rights and interviews.
- Translations and phone-sized layouts. The pages are fluid but were checked on desktop only.
- Antivirus scanning for uploaded files, encryption of the data folder and backups.
- Checking that the audit log has not lost rows from its end. Write down the chain head that "Check audit log" shows and keep it elsewhere.

## Earlier version

`project/` holds the first version of the two screens, built for the Claude Design canvas with made-up data and no server.

## ABAWD partner records (feasibility spike)

A test of whether community partners can send SNAP time-limit records (ABAWD hours and exemptions) straight to a state. It is a spike to prove the parts work, not a finished product.

- `spec/abawd-partner-api.openapi.json` is the open standard (OpenAPI 3.1, CC0). It defines two record types: monthly hours and an exemption with dates.
- `rules/abawd/abawd-pl119-21.json` holds the time-limit rules after Public Law 119-21 as dated data: ages 18 to 64, a child under 14, 80 hours a month, the remaining exemptions and the three removed ones. It also says which partner types may send which records. Citations marked `"verified": false` still need a check against the statute.
- `src/partners/` checks each record: the Ed25519 signature, that the partner is approved and its type may send that record, that the person has consented, and that the recordId is new. Every accepted or refused record goes into the audit log.
- `scripts/partner-sign.js` is all a partner needs: `node scripts/partner-sign.js keys my-org` makes a key pair, and `node scripts/partner-sign.js sign my-org.key record.json` prints the signed body to send.

Routes: `POST /api/partner/records`, `GET /api/abawd/people/{personId}/months?from=YYYY-MM&to=YYYY-MM`, `GET /api/partner/spec`. The routes `POST /api/admin/partners`, `POST /api/admin/partners/{id}/status`, `POST /api/consents` and `POST /api/consents/revoke` stand in for state staff screens and a consent screen.

Not done yet: sign-in for staff and people, network access beyond this computer, rate limits, key rotation, a partner web form, and a government security review.
