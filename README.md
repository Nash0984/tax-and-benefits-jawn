# Income verification screens

Two working screens for checking a household's income and deciding a SNAP benefit.

- `project/Main.dc.html` is the caseworker screen. It shows a queue of cases, the income on file, the benefit calculation step by step with the 7 CFR citation for each step, and a decision bar that refuses an amount that does not match the calculation.
- `project/Applicant.dc.html` is the applicant screen. The applicant chooses to have income checked automatically or to upload pay stubs, confirms what was found, and sends it.
- `project/canvas.json` places both screens on the Claude Design canvas.

All names, employers and cases are made up. Bracketed text such as `[AGENCY NAME]` is a placeholder.

## Where the figures come from

FY2026 limits, deductions and allotments for the 48 states and the District of Columbia come from the FNS fiscal year 2026 cost-of-living memo, effective October 1, 2025. The calculation follows 7 CFR 273.9 and 273.10, and the 30-day due date follows 7 CFR 273.2(g)(1).

## How to view

Open the pages on the Claude Design canvas. The pages load the canvas runtime from a file named `support.js`, which this repository does not include.

## What is not built yet

- A backend and database. State resets when the page reloads.
- Server-side checks. The amount match runs in the browser.
- Rules held as dated data. Figures and citations are written inside the page script.
- Real income sources, sign-in, roles and a case system connection.
- Household size, shelter costs, elderly and disabled rules, and first-month handling beyond the sample cases.
- Translations, file upload handling, tests and a deployment pipeline.
