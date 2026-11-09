# Income Verification Tool: Brainstorm and Options

Nov 9, 2026 · @Graham

**Status, 2026-11-09:** this is the working record. [Master Findings: Benefits Tech Strategy](https://claude.ai/artifact/3zYKGA8UCdqLY9k81Uo7GJ) supersedes its rankings, and the software scope applies. An independent review corrected these earlier statements, which stay below as history:

- **Payment error re-check ranked first:** qc\_platform already builds most of it, and Maximus competes. The first error rate a tool can still lower is FY2027's, which sets the FY2030 cost share (confirmed against H.R. 1 Sec. 10105).
- **Partner network as the only idea that gets harder to copy:** narrowed. The record format is easy to copy. Only signed relationships with partners and states are hard to copy, and phase 3 waits for one state's acceptance letter.
- **The 2027 Medicaid window as closed:** partly wrong. CMS can grant states good-faith exemptions into 2028 (confirmed: no later than 2028-12-31), so some states are still building.
- **SNAP administration share as proposed:** it already fell to 25% on 2026-10-01.
- **Grants, jobs and funder moves:** outside the software scope. They stay below for the record only.

## The core parts that carry over

Five parts of the tool work outside SNAP. Each one is a separate folder in the repo, so it can move to a new product without the screens.

| Part | Where it lives | What it does today | Where else it fits |
| --- | --- | --- | --- |
| Rules as dated data | `rules/snap-fy2026.json`, `snap-fy2027.json` | Holds each fiscal year's limits, deductions and allotments, with sources and CFR citations. Picks the file whose dates contain the application date. | Any program with yearly thresholds: Medicaid, WIC, LIHEAP, childcare subsidy, housing |
| Calculation that shows its steps | `src/calculation/` | Takes household facts and a rule set and returns the benefit plus every step. Has no database or web code. | Screeners, notice letters, quality control re-checks, appeals |
| Income source adapter | `src/income/employerRecordSource.js` | Reads `sample/employer-records.json` today. This is where a real payroll or wage data source plugs in. | Payroll APIs, state wage records, The Work Number, bank data |
| Applicant upload and instant check | `public/apply.html`, `src/applications/` | Lets a household check income instantly or upload pay stubs. | Renewals, periodic reports, work requirement hours |
| Hash-chained audit log | `src/audit/` | Each row stores the hash of the row before it. "Check audit log" finds any changed or deleted row. | Quality control evidence, appeals, payment error audits |

The server recomputes every amount and refuses one that does not match the calculation. That check carries over too: it blocks a caseworker from saving a wrong amount.

## Prior Claude work found

One earlier piece is a direct copy: the Design canvas "Income Verification Screens". Its files match the repo's `project/` folder byte for byte. Four other places hold related ideas with separate code. The largest is qc\_platform, which already has an income review and the same hash-chained audit pattern.

| Where | Item | Date | Relation to this tool |
| --- | --- | --- | --- |
| Artifact | [Income Verification Screens](https://claude.ai/artifact/LvV4pdLasubNKbYG3sfJEJ) | 2026-11-08 | Full copy of `project/canvas.json`, `Main.dc.html`, `Applicant.dc.html` |
| Artifact | [SNAP decision record, a rules-engine prototype](https://claude.ai/artifact/E41Muuo1KbE1BfBaYk9fXA) | 2026-10-03 | Earlier FY2027 SNAP calculation in cents, with a cited step per test |
| qc\_platform | `server/domain/income.ts`, `server/routes/income.ts` | 2026-11-08 | Income line review with method, date, flags and audit (TypeScript, Fastify) |
| qc\_platform | `server/audit/chain.ts` | 2026-11-08 | SHA-256 hash-chained audit log with a verifier, same pattern as `src/audit/` |
| qc\_platform | `research/jawn-rule-cards/calc-benefit.md`, FNS FY26 source file | 2026-10 | SNAP rule cards that overlap `rules/` |
| JAWNmono1 | `programs/snap/SNAPCalculationModel.ts` | 2026-05-30 | The large platform's SNAP calculation |
| JAWNmono1 | `incomeVerificationSweep.handler.ts`, `docs/reference/IEVS_DESIGN.md` | 2026-06 | Electronic income checks against federal data |
| JAWNmono1 | `WageVerificationStatusPanel.tsx`, `DocumentVerificationPage.tsx` | 2026 | Caseworker verification pages; jawnarch holds copies |
| apsllccode | `docs/demos.md`, `apps/llc/src/components/Sandbox.tsx` | 2026-11-09 | Website demo: pay stub upload checked against a rule, with an audit trail |
| Cloud session | "New session" (running) | 2026-11-09 | Adding tests to the apsllccode demo |
| Google Drive | "Payment error work: three working samples" | 2026-11-08 | Sample flag for a stale pay stub |
| Google Drive | JAWN source backups (`IncomeStep.tsx`, `ClientVerificationPortal.tsx`) | 2026-09-10 | Older applicant and caseworker screens |

The repo itself has 2 commits, both from 2026-11-08, and no pull requests. No cloud session used it before today.

The search had gaps. Session transcripts run near 1M tokens each, so only the newest 100 messages of 4 sessions were read. The og2 and ogqc1 repos were not searched in full.

## Civic tech landscape

The closest match is CMS's open source Emmy ([iv-cbv-payroll](https://github.com/DSACMS/iv-cbv-payroll), CC0). It pulls consented payroll data through Pinwheel and Argyle and sends the caseworker a PDF. No project found pairs that consented data with a step-by-step SNAP calculation, a decision check and a hash-chained log. That pairing is this tool's opening.

| Project | Who | License | What it does | Practice to take |
| --- | --- | --- | --- | --- |
| [iv-cbv-payroll (Emmy)](https://github.com/DSACMS/iv-cbv-payroll) | CMS, active 2026-11 | CC0 | Applicant logs in to payroll, consents, reviews data; agency gets a PDF and an email | Show the pulled data to the applicant before it goes to the agency |
| [iv-doc-uploader](https://github.com/DSACMS/iv-doc-uploader) | CMS and Nava, archived 2026-08 | CC0 | Income document upload | Upload as the fallback when no payroll link works |
| [income-reporting-playbook](https://github.com/DSACMS/income-reporting-playbook) | CMS | CC0 | Plain-language income terms for Medicaid and SNAP | Applicant page wording |
| [FFS-IncomeReportingToolkit](https://github.com/navapbc/FFS-IncomeReportingToolkit) | Nava, 2024 | CC0 | Nava's "Income Verification as a Service" work ([case study](https://navapbc.com/case-studies/facing-financial-shock)) | Consented payroll data beside government data |
| [oscer](https://github.com/navapbc/oscer) | Nava | Apache-2.0 | Medicaid work requirement tracking under H.R. 1 | Case history records |
| [its-log](https://github.com/navapbc/its-log) | Nava | CC0 | Compliance event logger, no hash chain in its README | This tool's chained log goes further |
| [snap-js-api-prototype](https://github.com/18F/snap-js-api-prototype) | 18F, archived 2021 | Not confirmed | SNAP rules API that returns the benefit and an explanation | Explainable calculation output |
| [policyengine-us](https://github.com/PolicyEngine/policyengine-us) | PolicyEngine, active | AGPL-3.0 | Dated SNAP parameters with legal references | Use as a test oracle for this tool's math |
| [la-doc-uploader](https://github.com/codeforamerica/la-doc-uploader) | Code for America | MIT | Louisiana document uploader with an ease rating | Ask for feedback after upload |
| [Argyle](https://argyle.com/government), [Truv](https://docs.truv.com/government/overview), [SteadyIQ](https://steadyiq.com) | Vendors | Paid | Payroll and gig income data for agencies; Truv has a caseworker portal | Plug in through `employerRecordSource.js` |
| [The Work Number](https://www.theworknumber.com/socialservices) | Equifax | Paid | USDA's $198.7M SNAP earnings contract with Equifax and Experian ([Nextgov, 2023](https://www.nextgov.com/digital-government/2023/11/usda-hopes-more-data-access-will-improve-states-snap-delivery/391839/)) | Free matches for states, if the contract still runs |

The design research points the same way:

- Code for America's [GetCalFresh research](https://codeforamerica.org/news/overcoming-barriers-how-getcalfresh-helps-applicants-submit-verifications) found next-day reminders raised 48-hour uploads from 15.2% to 22.6%.
- GetCalFresh upload sections split by category gave 20% more applications with at least one document.
- A [GSA and USDA trial](https://oes.gsa.gov/projects/2310-decreasing-snap-denial-rates/) of 33,574 applicants used a no-password mobile uploader. It cut denials for missing information by 1.1 points.
- Medicaid's "reasonable compatibility" rule ([42 CFR 435.952](https://www.ecfr.gov/current/title-42/chapter-IV/subchapter-C/part-435/subpart-J/section-435.952)) lets a state accept income within a set gap. Delaware used 10%.

Massachusetts (SNAP, Nov 2024) and Louisiana (Medicaid, May 2025) ran consent-based payroll pilots. Neither has published results.

## Brainstorm: features for the tool as it is

The strongest feature idea is to pair Emmy's consented payroll pull with this tool's explained calculation. Emmy stops at a PDF for the caseworker. This tool turns the same data into a checked benefit amount with citations.

The jobs the tool is hired for:

- When a household applies or renews, it wants to prove income once, without a trip or a fax, so it gets food money this month.
- When a caseworker has 40 cases due, they want an amount they can trust and defend, so a quality control review does not reverse it.
- When a state faces payment error penalties, it wants proof of every step, so an error rate audit has evidence on file.

Questions that open the space (How might we):

1. How might we confirm income in one session for a household with three gig jobs?
2. How might we let a caseworker approve a clean case in under two minutes?
3. How might we show a household why its benefit changed, in words it can check?
4. How might we catch a payment error before it is paid?
5. How might we keep the case moving when payroll data and a pay stub disagree?

Ideas, by SCAMPER lens:

| Lens | Idea | Evidence or source |
| --- | --- | --- |
| Substitute | Swap the sample employer file for Emmy's Pinwheel or Argyle adapters through `employerRecordSource.js` | [iv-cbv-payroll](https://github.com/DSACMS/iv-cbv-payroll), CC0 |
| Combine | Put the payroll pull, the pay stub upload and the calculation on one applicant page, with a review step before sending | Emmy shows data before sending |
| Adapt | Add a reasonable compatibility check: accept stated income within a set gap of the data | [42 CFR 435.952](https://www.ecfr.gov/current/title-42/chapter-IV/subchapter-C/part-435/subpart-J/section-435.952); Delaware used 10% |
| Modify | Text a next-day reminder when an upload is missing | GetCalFresh: 15.2% to 22.6% |
| Put to other use | Generate the notice letter from the calculation steps, each with its citation | Calculation already returns every step |
| Eliminate | Drop the password: a texted link opens the upload page | GSA and USDA trial: 1.1 points fewer denials |
| Reverse | Run the calculation backward: show the income at which the benefit changes, so a household knows what to report | New |

Two ideas remove work. The no-password link removes a login. Reasonable compatibility removes a document request when the data already agrees.

## Other products to build the core into

The strongest home for the core is a SNAP payment error re-check tool for state quality control teams. It needs every core part and has a funding deadline behind it. It also builds on qc\_platform, which you already have. Medicaid work requirement checks rank second. Fair hearing evidence packets rank third.

| Rank | Product | Who pays | Need | Competition | Effort from today | Core parts reused |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | SNAP payment error re-check: recompute a sampled case, show each step and citation, flag the gap | State SNAP quality control units | High. H.R. 1 ties each state's share of benefit costs to its error rate from FY2028 (from memory, check the law) | Low. No open source re-check tool found; qc\_platform is yours | Medium. qc\_platform already has income review and the same audit chain | All 5 |
| 2 | Medicaid work requirement check: confirm 80 hours a month, or income at that level, from payroll data | State Medicaid agencies | High. H.R. 1 checks start by 2027-01-01 (from memory, check the law) | High. Nava's [oscer](https://github.com/navapbc/oscer), CMS's [Emmy](https://github.com/DSACMS/iv-cbv-payroll), large vendors | Medium. New rule file and an hours test | Rules, adapter, upload, audit |
| 3 | Fair hearing evidence packet: rebuild the agency's math, show where it went wrong, print the citations | Legal aid offices, law school clinics | Medium. Every SNAP denial or cut can be appealed | Low. None found | Low. The calculation and citations exist; add a printable packet | Rules, calculation, audit |
| 4 | Rule change test service: run a set of cases through each new fiscal year file and compare to the state system | State eligibility system teams | Medium. SNAP values change each October | Medium. [policyengine-us](https://github.com/PolicyEngine/policyengine-us) does the math, but not as a state test service | Low. Rule files and calculation already split | Rules, calculation |
| 5 | Notice letter builder: write the benefit notice from the cited steps | State agencies | Medium. Unclear notices drive appeals | Low | Low | Calculation, rules |
| 6 | Small program income check for counties: childcare subsidy, LIHEAP, utility discounts | Counties, utilities | Medium. Large vendors skip small programs | Low | Medium. One rule file per program | All 5 |
| 7 | Community group pre-screener with explained results | Nonprofits | Low to medium | High. mRelief, PolicyEngine, many state screeners | Low | Rules, calculation |

&#91;embedded content: 7 options by need and competition\]

Positions show the table's ratings as zones, not exact scores. Options 3, 5 and 6 cluster in the niche corner and could share one build.

Three ideas were set aside. A consumer app faces Propel's head start. A payroll data broker needs contracts the tool cannot win alone. A full eligibility system duplicates JAWNmono1.

The first and third options can share one build. A recompute that shows where an amount went wrong serves a quality control reviewer and a legal aid lawyer alike.

## Who gets the value, and who pays

Only option 1 has a buyer who loses large sums without it. The households that benefit most never pay. Every other option either sells to a small budget or competes with a free tool.

| Option | Who gets the value | Practical value in real terms | Who pays, and why | Willingness to pay |
| --- | --- | --- | --- | --- |
| 1 Payment error re-check | State SNAP quality control staff; the state budget office | Finds wrong amounts before federal reviewers do. Each case shows the exact step and rule that went wrong, so training targets the real cause. | State SNAP agency. Under H.R. 1 a high error rate makes the state pay part of its benefit bill, so cutting the rate saves real money (from memory, check the law) | High |
| 2 Work requirement check | Medicaid enrollees who work; eligibility staff | A working enrollee keeps coverage without mailing pay stubs. Staff skip a manual check of hours each month. | State Medicaid agency, for the checks Emmy and its vendor miss, such as gig work and hours. CMS's Emmy is free, so it pays only for that gap. | Medium |
| 3 Fair hearing packet | Legal aid lawyers; households appealing a cut | A lawyer gets the agency's math rebuilt with citations in minutes instead of hours. A household wins back benefits it was owed. | Legal aid offices and law clinics, funded by grants. Budgets are small, so a foundation grant or a low flat fee is more likely than a contract. | Low |
| 4 Rule change test service | State eligibility system teams and their IT vendors | Catches a wrong number in the October rule update before it hits every case in the state. | The state IT office or its vendor. One bad table can mean a statewide overpayment or a mass recompute. | Medium |
| 5 Notice letter builder | Households reading notices; agency legal staff | A household can see why its benefit changed. The agency faces fewer appeals and fewer suits over unclear notices. | State agency, usually as an add-on to its eligibility system contract. It rarely buys this alone. | Low to medium |
| 6 Small program income check | County and utility staff running childcare, LIHEAP or discount programs | Replaces paper pay stub review in programs the large vendors ignore. | County human services or utility programs. Each budget is small, so revenue needs many customers. | Medium per customer, small totals |
| 7 Community pre-screener | Nonprofit navigators; people deciding whether to apply | Tells someone in five minutes if applying is worth it, and shows why. | Rarely anyone. mRelief, PolicyEngine and state screeners are free. | Low |

The money behind option 1 works like this (approximate, from memory): a state with $2B a year in SNAP benefits and an error rate of 10% or more would owe about 15%, or $300M a year. Getting under 6% would bring that to $0. Even one tier lower saves about 5%, or $100M. A tool that moves the rate a fraction of a point pays for itself many times over.

The current tool as built gives value to caseworkers (fewer wrong approvals) and applicants (one visit, no fax). An agency buys it only as part of options 1 or 2, because instant checks and uploads alone already exist in Emmy for free.

## More ideas with a paying buyer

The best new ideas sell to buyers who lose money when an income check or a benefit calculation is wrong. Private buyers in that position, such as affordable housing owners and hospitals, buy in weeks. States often take 12 to 18 months to buy anything. All rule and dollar facts below are from memory and need checking.

| Idea | Buyer | What a wrong answer costs them | Why they pay | Core parts reused | Competition |
| --- | --- | --- | --- | --- | --- |
| A. Tax credit housing income check: verify each tenant's income against the limit, cite the rule, keep a log an auditor can trust | Owners and managers of low-income housing tax credit buildings; their investors | One unqualified tenant can lead to an IRS noncompliance report and loss of tax credits on that unit | Credits are the investors' return; one finding costs more than years of software | All 5 | Medium: large property software firms include basic checks |
| B. HUD rent and income recertification check | Public housing authorities; Section 8 property managers | Rent set wrong; HUD review findings; repayment demands | HUD reviews files and new income rules are phasing in | All 5 | Medium |
| C. Hospital coverage finder: check a self-pay patient's income and enroll them in Medicaid or charity care | Hospitals and clinics | An unpaid bill becomes a Medicaid claim the hospital can collect | Every converted patient is revenue; vendors charge a share of what they recover | Rules, calculation, adapter, upload | High: many eligibility vendors |
| D. Coverage keeper for clinics under Medicaid work rules: track each patient's hours and exemptions, file proof before the deadline | Community health centers, clinics | A patient who loses Medicaid becomes unpaid care | Health centers rely on Medicaid revenue | Rules, adapter, upload, audit | Low for providers; states buy for themselves |
| E. Medicaid eligibility error re-check | State Medicaid agencies | Federal error-rate reviews can lead to repayments | Same pain as SNAP option 1, other program | All 5 | Low |
| F. SNAP overpayment claim calculator: rebuild what was overpaid, with citations that hold up at a hearing | State SNAP claims units | Claims lost at hearing; states keep a share of what they collect | A defensible claim is collected revenue | Rules, calculation, audit | Low |
| G. Unemployment earnings cross-check: find claimants paid wages in weeks they claimed benefits | State workforce agencies | Unemployment overpayments, a long-standing federal concern | Federal integrity funds have paid for this kind of tool | Adapter, rules, audit | Medium |
| H. Decision log for AI-assisted eligibility tools | Vendors who sell AI to benefit agencies | New state AI laws require records for high-stakes automated decisions | Vendors need proof to win contracts | Audit chain | Low |

The strongest by speed of sale is idea A. Buyers are private, the loss is concrete, and the core already does income checks, cited rules and a tamper-evident log. Idea E pairs with SNAP option 1 and doubles the market for the same build. Idea D is the most original: no one sells work rule compliance to clinics.

The cheapest test for A: ask three tax credit property managers how they check tenant income today and what their last audit found.

## Bigger: the core outside benefits

Income checks are one use of a general engine. It turns a rule into dated data, applies it to a case, shows each step with its citation, and keeps a record nobody can quietly change. Any business that makes rule-bound decisions and pays when one is wrong could buy that engine.

| Idea | Buyer | What a wrong decision costs them | How they would pay | Competition |
| --- | --- | --- | --- | --- |
| 1. Benefits rules feed: tested, cited rule files for every program in every state, updated when laws change | Eligibility system vendors, states, health plans, benefit apps | H.R. 1 changes SNAP and Medicaid rules through 2027; every vendor must recode dozens of states on deadline | Yearly subscription, like sales tax rate feeds sold to retailers | Medium: PolicyEngine is free but built for analysis, not production systems |
| 2. Payment re-check on contingency: recompute paid claims or benefits and flag overpayments | Health plans, Medicaid agencies, state programs | Money already paid out in error | A share of the money recovered, so no budget fight | High in health claims (large payment integrity firms); low in benefits |
| 3. Proof records for AI decisions: a per-decision log of inputs, rule, steps and reviewer | Companies using AI to decide hiring, lending, insurance or benefits | New laws such as the EU AI Act and Colorado's AI Act require records for high-stakes automated decisions | Per decision or per seat; vendors need it to pass buyer audits | Medium: governance tools track policies, few prove each decision |
| 4. Prior authorization decisions that cite the coverage rule | Health plans | A CMS rule now requires specific denial reasons and fast decisions | Software contract; fines and appeals cost more | High |
| 5. Paycheck re-check against federal, state and city wage rules | Mid-size employers, payroll firms, staffing agencies | Overtime and wage claims, often class actions | Subscription; one avoided suit pays for years | Medium |
| 6. Adverse action reasons for lenders: each denial cites the exact factor and rule | Banks, credit unions, fintech lenders | Federal lending law requires specific denial reasons, including for AI models | Per decision fee | Medium |
| 7. Federal grant spend check: test each cost against federal grant rules before it is charged | Nonprofits, universities, cities spending federal grants | Audit findings force repayment of disallowed costs | Subscription priced by grant size | Low to medium |
| 8. Veterans claim builder: compute the combined disability rating and back pay with citations | Veterans service officers, accredited attorneys and agents | Underrated claims leave money unpaid; attorneys earn a share of back pay | Per case fee to attorneys and agents | Medium |
| 9. Bill impact preview: show how a proposed bill changes benefits per household and state cost | Legislative staff, advocacy groups, lobbyists | Votes taken without knowing who loses coverage | Subscription for groups that track many bills | High: PolicyEngine and think tanks |

Three bets stand out:

1. The rules feed is the largest. It makes the rule files the product, and every other idea here becomes a customer of it.
2. Contingency re-checks are the easiest to sell. The buyer pays only from money found, so no budget line is needed.
3. AI proof records ride a legal deadline. The hash-chained log is already built and tested.

Cheapest test for the rules feed: ask two eligibility system vendors what H.R. 1 rule updates cost them per state.

The laws named here (H.R. 1, the EU AI Act, Colorado's AI Act, the CMS prior authorization rule, federal lending rules) are cited from memory and need checking for dates and scope.

## Evaluation: ABAWD exemption community partner portal and API

This idea is worth building. H.R. 1 put millions more adults under SNAP's 3-month time limit, and states are verifying hours and exemptions by phone and paper. The portal lets any approved community partner send a signed record of hours or an exemption straight to the state. One open standard would let every partner and every state use it.

What changed, per Kansas's [policy memo of 2025-10-22](https://content.dcf.ks.gov/ees/KEESM/Policy_Memo/25-10-08%20ABAWD%20Changes.pdf) on Public Law 119-21:

- The time limit now covers adults 18 to 64, up from 18 to 54.
- A parent is exempt only with a child under 14 in the home.
- Exemptions for veterans, people who are homeless and former foster youth up to age 24 are gone.
- New exemptions cover Indian, Urban Indian and California Indian people as defined in the Indian Health Care Improvement Act.
- Kansas staff must cold call each client, send notices by hand and use workaround codes until its eligibility system is updated.

That last point is the opening: states have the rule but no system to collect proof from the places where people work, volunteer or get care.

### What it is

- One open API standard, published as an OpenAPI file under an open license, for two record types: hours of work, volunteering or training in a month; and an exemption fact with a reason code and date range.
- A free open source reference portal for small partners: a web form, no install.
- The same API for large partners whose systems can send records in bulk.
- A state side that checks each record's signature, the partner's approval status and the person's consent, then passes it to the eligibility system.
- The existing hash-chained log, so every record, change and decision can be proven later.

&#91;embedded content: partner portal flow · 6 parts\]

The open standard sits in the middle, so any partner system and any state system can join without a custom link.

### Who can submit

The aim is every partner the law allows. States can accept proof from third parties who know the facts, called collateral contacts under [7 CFR 273.2(f)](https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-273/subpart-A/section-273.2). Unpaid work also counts toward the 80 hours when verified (from memory, 7 CFR 273.24; check). Each state still decides which partners it approves.

| Partner type | What they send | Notes |
| --- | --- | --- |
| Employers, staffing agencies, gig platforms | Hours worked per month | Large platforms would use the API in bulk |
| Food banks, nonprofits, faith groups, volunteer sites | Volunteer hours | Most need the free web form |
| SNAP job training and workforce programs | Attendance hours | WIOA program participation counts as a qualifying activity ([NCSL](https://documents.ncsl.org/wwwncsl/Human-Services/SNAP%20Employment%20and%20Training%20Optimizing%20Partnerships%20to%20Boost%20Economic%20Security.pdf)) |
| Clinics, doctors, behavioral health providers | "Unfit for work" exemption, dates only | Sends the fact and dates, never a diagnosis |
| Treatment programs | Treatment program exemption | Substance treatment records fall under 42 CFR Part 2 consent rules |
| Shelters, case managers, schools | Pregnancy, caring for a child under 14 or an incapacitated person, student status | Each needs the person's consent |
| Tribal enrollment offices, Indian Health Service and urban Indian clinics | Tribal membership for the new exemption | A new verification need created by H.R. 1 |

### Who would pay, and why

| Buyer | Why they pay | How |
| --- | --- | --- |
| Medicaid managed care plans | Medicaid work rules under H.R. 1 count the same hours for many of the same adults; a member who loses coverage stops paying the plan | Per member fee or contract; one hours record serves SNAP and Medicaid |
| State SNAP agencies | Replaces cold calls and hand-sent notices; fewer wrong closures and errors | State contract or federal admin funds |
| SNAP job training partners | They already track hours; the portal files them | Up to 50% federal reimbursement of non-federal spending through third-party partnerships ([Texas guide](https://twc.texas.gov/sites/default/files/wf/docs/snap-et-tpp-guide-twc.pdf)) |
| Hospitals and health centers | Patients who keep SNAP and Medicaid keep paying for care | Subscription |
| Food bank networks and funders | Keeps clients fed and reduces pantry demand | Grants for the open source portal |
| Workforce boards and counties | Same hours count for their own program reports | Shared cost with the state |
| Gig platforms and staffing firms | Their workers keep benefits; it reduces paperwork requests | Free API, which grows the network |

The strongest buyer is probably the Medicaid managed care plan. Its revenue depends on members staying enrolled, and it can sign a contract much faster than a state.

### Security it must meet

The open standard can be free while each deployment meets government rules:

- NIST SP 800-53 moderate controls, the usual baseline for state systems; StateRAMP authorization for cloud hosting where states require it
- Identity proofing for partner staff under NIST SP 800-63
- SNAP data confidentiality under 7 CFR 272.1(c)
- HIPAA for clinic records and 42 CFR Part 2 for treatment records, solved by sending only an exemption code and dates
- A recorded consent from the person for each partner
- Signed records plus the hash-chained log, so fake or altered hours can be traced to a partner account

### Competition

Nava's [oscer](https://github.com/navapbc/oscer) tracks Medicaid work rules for states. CMS's [Emmy](https://github.com/DSACMS/iv-cbv-payroll) pulls payroll data. Neither offers an open partner standard for volunteer hours and exemption facts. State vendors build closed provider portals one state at a time.

### Risks and cheapest tests

| Risk | Cheapest test |
| --- | --- |
| A state will not accept partner records as proof | Ask one state SNAP policy office if a signed partner record meets 7 CFR 273.2(f) |
| Small partners will not enter data | Map how one food bank tracks volunteer hours for 20 clients today |
| Fake hours | Pilot with approved partners only; review the log for one month |
| Security approval takes too long | Host the first pilot inside the state's own cloud |
| Managed care plans will not pay | Ask one plan what a lost member costs per month |

Rule details above come from one state's memo and two partner guides. The FNS memos on fns.usda.gov blocked automated reading and should be read directly.

### Technical feasibility: tested 2026-11-09

The core works. A spike in [pull request #1](https://github.com/Nash0984/income-verification-screens/pull/1) sends a signed partner record end to end, and 67 of 67 tests pass. The parts still missing are deployment and security work, with no open design questions.

| Part | Result | How it was tested |
| --- | --- | --- |
| Open API standard | Works | OpenAPI 3.1 file under CC0, served at `/api/partner/spec` |
| Rules after Public Law 119-21 as data | Works | Ages, child under 14, 80 hours, 7 exemptions, 3 removed; partner types per record set in the file |
| Partner signing with no special software | Works | `scripts/partner-sign.js` made an Ed25519 key and signed a record with Node only |
| Signature check | Works | Wrong key and an edited record both refused |
| Partner type limits | Works | A food bank cannot send a medical exemption |
| Consent | Works | No consent refused; revoked consent stops new records |
| Suspended partner | Works | Refused |
| Removed exemptions | Works | "Veteran" refused with the law named |
| Duplicates and corrections | Works | Same record ID refused; a correction replaces the earlier record |
| Hours from several partners | Works | 50 + 35 hours from two records gave "met" for the month |
| Audit trail | Works | Every accepted and refused record logged; chain verifies |
| End to end on the real server | Works | Pantry signed 82 October hours; status showed "met"; 14 log entries intact |

Still to build before a pilot:

- Sign-in for state staff and people, and an access policy per role
- Network access beyond one computer, with TLS and partner authentication beside the signature
- Rate limits, since refused records are logged and could flood the log
- Partner key rotation and revocation
- A web form for small partners, where the portal holds their key
- A real consent screen and a way to hand the person's state ID to the partner
- Citation checks: every rule file citation is marked unverified
- A security review against NIST SP 800-53 moderate controls

## New ideas from all your work

The best new products package what you have already built: qc\_platform (about 1,302 tests), JAWN (about 20,200 tests), the Partner Change Reporting demo and 117 source documents. None of it has a customer yet. The strongest new idea is an exemption finder for work requirements. It checks existing data before anyone is asked for proof, with a deadline of 2027-01-01 behind it.

The review covered 6 repos, 131 artifacts, about 60 Drive files, Notion, 19 cloud sessions, 6 federal and market connectors, Hugging Face, alphaXiv, Consensus and datasets.ai.

### What the outside signals say

| Signal | Figure | Source |
| --- | --- | --- |
| Medicaid community engagement checks must run by 2027-01-01 | CMS-2454-IFC, effective 2026-07-31 | [Federal Register 2026-11094](https://www.federalregister.gov/d/2026-11094) |
| CMS data matching for community engagement checks; comments open | Due 2026-11-30 | [Regulations.gov](https://www.regulations.gov/commenton/CMS_FRDOC_0001-4475) |
| SNAP payment error rate, FY2025 | 10.62%, $10.1B improper; state cost share from FY2028 | [USDA, 2026-06-24](https://www.usda.gov/about-usda/news/press-releases/2026/06/24/usda-announces-fy-2025-state-payment-error-rates-snap) |
| Proposed cut of the federal share of SNAP admin costs | 50% to 25% from FY2027 | Federal Register 2026-12696 |
| States paying incumbents for work requirement changes | Missouri about $33M, Iowa $20M+, Illinois $12M+ | [KFF Health News via CPA Practice Advisor](https://www.cpapracticeadvisor.com/2026/04/06/states-pay-deloitte-others-millions-to-comply-with-trump-law-to-cut-medicaid-rolls/180889/) |
| Minnesota buying verification for about 200,000 people | Due 2026-05-26 | [DBN digest](https://digitalgovernmenthub.org/wp-content/uploads/2026/05/2-9-26health.pdf) |
| SNAP Earnings Verification grant to states | Up to $38M, to 2028-09-30 | [FNA](https://fns-prod.azureedge.us/grants/snap/earnings-verification-support-fy26) |
| Automated Medicaid renewals in 4 states | Paperwork denials down 8.3 points | [Herd et al. 2025](https://consensus.app/papers/details/6dc689c3321c5baab7964c0a87e65536/?utm_source=claude_desktop) |
| Work requirements in Connecticut SNAP | Participation down 25%; people with diabetes 91% likelier to lose it | [Ndumele et al. 2024](https://consensus.app/papers/details/a43b8a1f51755cdf8dd900fc1aa48a59/?utm_source=claude_desktop) |
| Direct competitor in SNAP accuracy | Maximus AI tool, Jan 2026 | [WashingtonExec](https://washingtonexec.com/2026/01/maximus-launches-ai-tool-to-help-states-improve-snap-accuracy) |

No vendor, grant or rule found offers a partner-facing API for hours or exemptions. USDA's nutrition agency is now the Food and Nutrition Administration (FNA) since 2026-06-01.

### New ideas, ranked

| Rank | Idea | Built from | Buyer and why they pay | Competition |
| --- | --- | --- | --- | --- |
| 1 | Exemption finder: before asking for proof, check claims codes, SNAP data, wage data and partner records, and exempt whoever qualifies | JAWN ex parte sweep and Medicaid work hours; IEVS check; your "find, don't ask" playbook; medical frailty idea | State Medicaid agencies and managed care plans: every wrongful loss of coverage costs a plan its member and a state a re-enrollment | Nava OSCER, CMS Emmy, Conduent, incumbents' change orders |
| 2 | One partner network for SNAP ABAWD and Medicaid hours: merge Partner Change Reporting with the signed API, using the same record format as Emmy and OSCER | Partner Change Reporting demo; merged ABAWD spike | Same states; partners report once for both programs | None found |
| 3 | Eligibility engine test kit: test cases built from your 118 cited rules and a synthetic population, used to accept or reject a vendor's change | JAWN rules format and axioms; [populace-us](https://hf.co/datasets/policyengine/populace-us); your "AI procurement test kit" idea | State procurement and oversight teams paying $1.6M to $33M per change order | Low |
| 4 | Free cost-share calculator for all 53 SNAP agencies, as the door to a QC sale | qc\_platform cost-share simulator; FY2025 error rates | Free; leads to qc\_platform sales before FY2028 | Maximus |
| 5 | Payment error prevention: before-approval warnings plus the SNAP QC risk model for 53 jurisdictions | qc\_platform pre-approval flags; jawnarch QC trees | SNAP agencies facing cost share | Maximus, Deloitte |
| 6 | Rule change watcher: pin each coded rule to its statute text and flag rules whose source changed | JAWN policy scrapers; [docketx/us-statutes](https://hf.co/datasets/docketx/us-statutes); hash-chained log | Eligibility vendors and states that must update on deadline | Low |
| 7 | Pay stub tamper check: arithmetic, year-to-date and employer checks against fake stubs | Income verification tool; [LAVA paper](https://www.alphaxiv.org/abs/2608.16763); fake stub generators on Hugging Face | States and verification vendors | Medium |
| 8 | Noncitizen eligibility checker and VITA Schedule 3-A screener | PRWORA mock-ups; jawn VITA app | Grants: Prosperity Now VITA fund (due 2027-01-27); VITA sites | None found |
| 9 | Paperwork-loss early warning: predict who will lose coverage for paperwork alone and contact them first | JAWN churn models | Managed care plans; 37% of people who lost coverage in Wisconsin came back within 6 months ([Dague 2024](https://consensus.app/papers/details/496733fac46f51b1a0a65718ed7bf1ba/?utm_source=claude_desktop)) | Medium |

Ideas 1 and 2 are one product sold together. Idea 4 is the cheapest step and feeds idea 5.

### Testable bets, scored

Each bet is scored for uncertainty (1 to 5) times damage if wrong (1 to 5). Test the highest first.

| Bet | Type | Wrong if | Uncertainty | Damage | Score |
| --- | --- | --- | --- | --- | --- |
| A state Medicaid agency will pilot an outside exemption finder | Demand | 0 of 5 agencies agree to a pilot call within 60 days | 5 | 5 | 25 |
| States will pay for an independent engine test kit | Demand | 0 of 3 procurement or oversight leads would fund it | 4 | 5 | 20 |
| At least 20% of people flagged as not complying qualify for an exemption visible in existing data | Problem | A synthetic Virginia audit finds under 5% | 4 | 4 | 16 |
| An LLC can get state data for a pilot without federal cloud approval | Feasibility | 2 states require FedRAMP or StateRAMP first | 3 | 5 | 15 |
| Maximus or Deloitte will not give QC tools away inside existing contracts | Demand | A state names a bundled tool as its reason to pass | 3 | 4 | 12 |
| The free calculator brings QC directors to a demo | Demand | Fewer than 3 demo requests from 53 agencies | 3 | 3 | 9 |

The riskiest bet is the first one. The cheapest test is five calls to Medicaid community engagement leads in Minnesota, Ohio, Virginia, Maryland and Delaware. A public comment on the CMS matching notice by 2026-11-30 would also show the work in front of CMS.

### Corrections to earlier sections

- The H.R. 1 cost share is confirmed: states pay up to 15% of benefit costs from FY2028, tied to the error rate.
- The Medicaid work requirement date is confirmed as 2027-01-01 by CMS-2454-IFC.
- Earlier sections ranked a SNAP payment error re-check first. qc\_platform already builds most of it.
- The ABAWD spike repeats part of the Partner Change Reporting demo. The two should merge.

## Stress test of the top three ideas

The engine test kit should go first, and the partner network should be built underneath it. Three separate reviews agree that the test kit is the easiest to sell. It needs no personal data and no federal cloud approval, and nothing free competes with it. The partner network is the only idea that gets harder to copy as it grows. The exemption finder cannot be sold directly before 2027-01-01, because states are already building inside existing contracts.

| Idea | Devil's advocate | Sceptical buyer | Moat |
| --- | --- | --- | --- |
| Exemption finder | Fails on free tools, no data access and a closed buying window | State asks Deloitte; plan cannot grant exemptions. About $50k to $150k as a subcontract in 2027 (estimate) | Medium copy risk; defensible only if pooled match results are kept |
| Partner network | Partners lack staff and fear liability; CMS could add the same endpoint; legal basis untested | "Name three food banks who signed up." About $100k to $300k a year once partners exist (estimate) | Low copy risk; signed partners take years to gather and each state brings the next |
| Engine test kit | Survives best; weakest belief is that test evidence changes what a state pays | Most sellable: $25k to $75k per state, or $75k to $150k as a subcontract to an independent testing firm (estimate) | High copy risk; PolicyEngine's open rules make it easy to rebuild |

What the reviews changed:

- **Sell through others.** Every buyer route ran through an incumbent vendor or an independent testing firm such as BerryDunn, PCG or CSG Government Solutions. A direct state contract with a one-person firm is unlikely.
- **Publish the rules openly.** The 79 rule cards, the 118 proved rules and the test kit should be open source. That builds trust with states, since closed rules cannot beat PolicyEngine's open ones.
- **Keep the partner data.** Keep the signed partner records, the partner registry and pooled exemption results as the private asset.
- **Put data rights in the first contract.** State contracts usually give the state the outcome data. The first pilot needs a clause allowing pooled, de-identified results, or no feedback loop forms.
- **Use a consortium for scale.** Over 50 states need a neutral steward for the open record format, such as a state human services association.

First three moves, cheapest first:

- [ ] Offer the test kit at no cost to 5 independent testing firms and 1 state test lead, run against one published change order. Wrong if 0 agree by 2026-12-09.
- [ ] Publish the open partner record format, merged from Partner Change Reporting and the signed API, compatible with Emmy and OSCER
- [ ] Ask 3 state Medicaid policy leads, in writing, whether signed partner records count as proof under CMS-2454-IFC; have a qualified attorney review the answer

The change order figures came from one news report, and the $600M vendor pledge figure came from one web source. Both need a primary document before use in a pitch.

## Re-evaluation: proving viability to civic tech groups and funders

Through this lens the ranking flips. The work worth most is what you give away in public: merged PolicyEngine pull requests, a co-authored replication with the Better Government Lab, and open cited rules for the Beeck Center community. Each one is proof a hiring manager, partner or funder can check in minutes. The products from earlier sections become the evidence behind those moves, not things to sell first.

### What each group needs now, and the asset that fits

| Group | What they need now (as of 2026-11-09) | Your best asset | Proof they can check |
| --- | --- | --- | --- |
| [PolicyEngine](https://github.com/PolicyEngine/policyengine-us) | 78 open SNAP issues, 7 open ABAWD issues; H.R. 1 and Medicaid work rules unfinished | 79 rule cards, draft rules for 56 jurisdictions, Maryland DHS experience | Merged pull requests with statute citations |
| [Code for America](https://codeforamerica.org/partner-with-us/anthropic/) | Work requirements toolkit; SNAP Policy Navigator built with Anthropic needs checked answers | SNAP calculation tool with CFR citations | An evaluation set that scores Navigator answers against cited rules |
| [Beeck Center Digital Government Network](https://digitalgovernmenthub.org/get-involved/rules-as-code-interest-area/) | Its 2025 study found no US agency publishes eligibility code openly | 118 Z3-proved SNAP rules | The rules published openly and submitted to the Hub library |
| [Better Government Lab](https://digitalgovernmenthub.org/wp-content/uploads/2026/05/Reducing-SNAP-Error-Rates_-Initial-Observations-from-Modeling-Public-QC-Data.pdf) | Wants to confirm its SNAP error findings with states that hold full QC data | SNAP QC platform; Maryland DHS contacts (Maryland FY2025 error rate 13.08%) | A co-authored replication on one state's data |
| [US Digital Response](https://www.usdigitalresponse.org/resources/how-states-can-improve-snap-payment-accuracy-lessons-from-our-work-with-three-states) | SNAP payment accuracy work with Arizona, North Carolina and Maryland | SNAP QC platform | A tool their state partners can use |
| [Nava PBC](https://job-boards.greenhouse.io/navapbc/jobs/4417346009) | Policy Strategist, Medicaid integrated eligibility, $109,800 to $121,500 | JAWN | Portfolio plus pull requests |

### PolicyEngine issues that fit your assets

| Issue | What it fixes | Your asset |
| --- | --- | --- |
| [#10728](https://github.com/PolicyEngine/policyengine-us/issues/10728) | Maryland SNAP asset test wrongly counts stocks and bonds (opened 2026-11-08) | Maryland DHS experience, COMAR |
| [#9662](https://github.com/PolicyEngine/policyengine-us/issues/9662) | ABAWD rules applied early and never sunset on 2030-10-01 | Statute citations |
| [#8967](https://github.com/PolicyEngine/policyengine-us/issues/8967) | ABAWD time-limit counting, waivers, discretionary exemptions | ABAWD rules file and records API |
| [#8820](https://github.com/PolicyEngine/policyengine-us/issues/8820) | SNAP H.R. 1 work requirement gaps by state | Draft rules for 56 jurisdictions |
| [#8576](https://github.com/PolicyEngine/policyengine-us/issues/8576) | Medicaid community engagement verification mechanics | Medicaid records API |
| [#8075](https://github.com/PolicyEngine/policyengine-us/issues/8075) | Federal and state cost split under H.R. 1 | Cost-share simulator |
| [#9389](https://github.com/PolicyEngine/policyengine-us/issues/9389) | Noncitizen rules miss the veteran and active-duty exception | PRWORA mock-ups |
| [#350](https://github.com/PolicyEngine/policyengine-us/issues/350) | SNAP integration tests from QC data | SNAP QC platform; this is the test kit idea, given away |

Whether anyone is assigned to these issues could not be checked.

### Funding that is open or close

| Funder | Status | Amount | Can an LLC apply |
| --- | --- | --- | --- |
| [Cities Deliver](https://www.rockefellerfoundation.org/news/rockefeller-openai-50-million-partnership-cities-improve-public-services-ai) (Rockefeller and OpenAI foundations) | Due 2026-11-29; must partner with a city | $500K to $2M over 24 months | Unverified; check the FAQ or use a fiscal sponsor |
| PBIF ([Route Fifty](https://www.route-fifty.com/artificial-intelligence/2026/04/nonprofit-puts-10m-help-agencies-test-ai-tools-benefits-modernization/412951/)) | Spring 2026 call closed; next call not announced. Example topic: AI flagging SNAP case file errors | Up to $500K early concept; $500K to $2M pilot | "Startups" named eligible (unverified) |
| [NextLadder via DRK](https://www.drkfoundation.org/news/the-drk-nlv-navigation-technology-initiative/) | Rolling | $300K plus up to $500K in kind | For-profits yes, but needs a paying customer first |
| Arnold Ventures, RWJF | 2026 calls closed | Varies | Needs a research partner |
| Ballmer, Casey, Blue Meridian, Schmidt | Invitation only | n/a | No |

Fiscal sponsors for grant-only funders: Code for Science and Society (15% fee), Aspiration, and Open Source Collective (about 10%, open source only).

### Earlier ideas, re-ranked for this lens

| Earlier idea | Re-framed as | Proves viability to |
| --- | --- | --- |
| Engine test kit | Open test suite contributed to PolicyEngine (#350) and the Beeck Center Hub | PolicyEngine, Beeck Center, Code for America |
| SNAP QC platform | Replication of the Better Government Lab's error findings on Maryland data; then a PBIF bid | Better Government Lab, PBIF, USDR |
| Partner records API and Partner Change Reporting | Open record format for the Beeck Center rules-as-code community; core of a Cities Deliver bid with Philadelphia | Beeck Center, Rockefeller and OpenAI foundations |
| Cost-share simulator | Pull request for #8075 | PolicyEngine, state agencies |
| PRWORA checker | Pull request for #9389 plus the open screener | PolicyEngine, VITA networks |
| SNAP calculation tool | Evaluation set for the SNAP Policy Navigator | Code for America |

The moat analysis already said to open-source the rules. This lens agrees: give away the rules and tests to build standing, and keep the partner network for later.

### Best five moves

- [ ] Side task, not a main idea: choose which PolicyEngine fixes are worth your time from the outline below
- [ ] By 2026-11-29: decide on Cities Deliver with the City of Philadelphia, built on the partner records API; confirm LLC eligibility or use a fiscal sponsor
- [ ] Apply to Code for America, Program Director, Safety Net ([job 8080688](https://job-boards.greenhouse.io/codeforamerica/jobs/8080688), $121,869 to $149,188); offer the cited calculation tool as a Navigator evaluation set
- [ ] Offer the Better Government Lab a co-authored replication on Maryland QC data, run in qc\_platform
- [ ] Publish the 118 cited rules and the partner record format openly; submit both to the Beeck Center Hub and email rulesascode@georgetown.edu

Not verified: PBIF's next call date, LLC eligibility for PBIF and Cities Deliver, who wrote the Better Government Lab report, and whether the PolicyEngine issues are already assigned. The 27 county SNAP files in Drive are synthetic data, per the owner. Label them as synthetic in their file names and in the "Whole-record analyses" artifact, so a reviewer does not mistake them for real recipient records. The Firebase key listed there is probably a placeholder, per the owner; mark it as one, and a quick check in the Firebase console would confirm no live project uses it.

### Side task: possible PolicyEngine fixes, outline only

These are small, unpaid contributions that build public standing. None is drafted. Pick any worth doing, and only those get built out. Effort is a rough guess.

| Issue | What the fix would be | Effort | Already known |
| --- | --- | --- | --- |
| [#10728](https://github.com/PolicyEngine/policyengine-us/issues/10728) Maryland asset test | Add a Maryland list of countable resources (bank accounts only) and use it in place of the federal list for Maryland. It only matters for elderly or disabled households above 200% of the poverty line, the one group Maryland's broad categorical eligibility does not cover. | Small: 1 parameter, 1 formula change, 2 tests | Maryland SNAP Manual, October 2026, §200.41A: "Exclude all resources except for cash on hand and checking and savings accounts." PolicyEngine has no separate variable for cash on hand. |
| [#9662](https://github.com/PolicyEngine/policyengine-us/issues/9662) ABAWD dates | Correct when the 2023 Fiscal Responsibility Act rules start and add their 2030-10-01 end date | Small | Needs the statute dates checked |
| [#9389](https://github.com/PolicyEngine/policyengine-us/issues/9389) Noncitizen exception | Add the veteran and active-duty exception from 8 USC 1612 and 1613 | Small to medium | Your PRWORA mock-ups cover the rule |
| [#8967](https://github.com/PolicyEngine/policyengine-us/issues/8967) ABAWD counting | Model the 3-in-36 month count, county waivers and discretionary exemptions | Medium to large; needs month-to-month memory the model may lack | ABAWD rule file from the prototype |
| [#8075](https://github.com/PolicyEngine/policyengine-us/issues/8075) Cost split | Split SNAP and Medicaid costs between federal and state under H.R. 1 | Medium | qc\_platform cost-share simulator |
| [#8820](https://github.com/PolicyEngine/policyengine-us/issues/8820), [#8576](https://github.com/PolicyEngine/policyengine-us/issues/8576), [#350](https://github.com/PolicyEngine/policyengine-us/issues/350) | State work requirement gaps, Medicaid verification mechanics, tests from SNAP QC data | Large; each is a project | Not looked at |

Only #10728 was traced in their code. Their code was read but never run, so the outline is unverified.

## Refined idea: partners send proof so people stop carrying paperwork

The idea holds up, but its real window is 2028, not 2027. From 2028-01-01 the federal Medicaid rule requires states to collect documentation "whenever documentation is reasonably available." A signed record from a hospital, clinic or food bank is exactly that. The design must start with the person and only ever help them, or civic tech groups will read it as surveillance. Nobody will pay until one state names partner records as accepted proof.

This is a summary of research, not legal advice. Items marked "attorney" need a qualified lawyer.

### The refined design

- **Shift the work onto institutions.** Hospitals, clinics, food banks, employers and workforce programs that already hold the facts send them. This is the administrative burden argument of Herd and Moynihan, who lead the Better Government Lab.
- **The person starts it and can stop it.** One consent covers each partner, with an expiry, and can be revoked at any time.
- **Records only exempt or add hours.** A record never reports that someone failed to comply.
- **The state uses its own data first.** It checks claims, wage, SNAP and TANF data first, as both federal rules require. Partner records fill the gaps that remain.
- **Hospitals send Medicaid facts directly.** Medicaid facts can go hospital to Medicaid agency with no patient courier. SNAP facts and substance treatment facts need the person's signed consent naming the recipient.
- **Minimum information.** An exemption category and dates, never a diagnosis.

### What you have already built

| Piece | Where | State |
| --- | --- | --- |
| "Find, don't ask" playbook: 7 data sources ranked, 4 verification tiers | Drive, "ABAWD Exemption Forms and Processes", 2025-10-21 | Written; partners appear only for outreach |
| Signed partner records, consent, partner types, audit log, open spec | income-verification-screens, merged 2026-11-09 | 15 tests; SNAP only, no Medicaid record type |
| Partner Change Reporting: keyed API, data agreement gate, fraud score, staff queue | Artifact and JAWN `communityPartnerCertification.service.ts` | Demo and 912-line service |
| Medicaid work hours, medical frailty exemption, ex parte sweeps | JAWN | 31 and 14 tests |
| Consent records for employer checks: separate use and disclose consents, 1-year expiry | qc\_platform `employer_verification.ts` | Built |
| PBIF draft, "AI Assist for SNAP/Medicaid Work Verification", $1,210,613 | Drive, per-work-portfolio.md | A $1.2M award was announced 2025-12-30; whether it is this proposal is open |

Two defects turned up. JAWN's SNAP exemption list still includes veteran, homeless and former foster youth, which H.R. 1 removed. The playbook's section 5.1 still lists veterans and homeless people as able to self-attest.

### Legal basis

| Flow | Basis | Status |
| --- | --- | --- |
| Hospital or clinic to Medicaid agency | HIPAA counts a health plan's eligibility work as "payment" ([45 CFR 164.501](https://www.law.cornell.edu/cfr/text/45/164.501)); providers may disclose for another covered entity's payment ([164.506(c)(3)](https://www.law.cornell.edu/cfr/text/45/164.506)); health oversight is a backup ([164.512(d)](https://www.law.cornell.edu/cfr/text/45/164.512)) | Plausible without patient authorization; attorney to confirm community engagement counts as payment |
| Any health facts to SNAP | SNAP is not a HIPAA health plan; needs an authorization with recipient, purpose and expiry ([164.508](https://www.law.cornell.edu/cfr/text/45/164.508)) | Needs signed consent |
| Substance treatment records | 42 CFR Part 2, enforced since 2026-02-16; consent must name the recipient or class ([2.31](https://www.law.cornell.edu/cfr/text/42/2.31)) | Consent required; exclude until reviewed |
| Employer, food bank or workforce program hours | Generally not health information; the federal rule expects "a point of contact at the organization who can confirm the hours" | Green light |
| State must use its own data first | Medicaid: "all reliable information available to the State" (435.557(c)); SNAP: "first attempt to verify exception status using information available" ([273.24(l)](https://www.law.cornell.edu/cfr/text/7/273.24)) | Partner records come second |
| Medicaid documentation from 2028 | Required "whenever documentation is reasonably available" (435.557(b)(2)); frailty self-attestation allowed once per enrollment (435.557(f)) | The opening for partner records |

The closest precedent is hospital presumptive eligibility ([42 CFR 435.1110](https://www.law.cornell.edu/cfr/text/42/435.1110)). Qualified hospitals make findings the state must accept, under performance standards the state sets. A certified-partner model could follow it. Rule text is from the CMS interim final rule ([Federal Register 2026-11094](https://www.federalregister.gov/documents/2026/06/03/2026-11094/medicaid-program-community-engagement-requirement-for-certain-individuals)).

### What the research says

- **Arkansas, 2018:** 18,000 adults lost coverage, employment did not rise, and over 95% already met the rule or were exempt ([Sommers 2020](https://consensus.app/papers/details/44f519e6847f5acfbf5ea4d3eed11657/)). Paperwork caused the losses, not work.
- **Georgia Pathways:** spent $54.2M on administration against $26.1M on care ([ProPublica](https://www.propublica.org/article/georgia-pathways-medicaid-work-requirement-gao-report)).
- **Ex parte renewals:** automating them cut procedural denials by 8.3 points ([Herd 2025](https://consensus.app/papers/details/6dc689c3321c5baab7964c0a87e65536/)).
- **No evaluation exists of verification sent by partners.** That gap is a research opening for the Better Government Lab.
- **New York** plans to use its health information exchange for exemptions ([Manatt](https://www.manatt.com/insights/newsletters/health-highlights/how-health-information-exchanges-can-identify-medically-frail-work-requirement-exemptions)), so hospital data flows to Medicaid already have a model.

### Stress test

| Attack | How likely to kill it | Answer in the refined design |
| --- | --- | --- |
| States already hold most exemption data | High | Measure the gap first; target the categories data misses |
| Partners get work and liability, no pay | High | Paid through managed care plans or job training reimbursement; a no-code form; written safe harbor for honest errors |
| An exemption code still reveals health facts | Medium to high | Medicaid only for health facts; exclude treatment programs; attorney memo |
| A signature proves who signed, not the truth | Medium | Certified partners on the presumptive eligibility model; audits; key revocation |
| State lookups look like surveillance | Medium | Person starts every request; records only help; drop the risk score |
| CMS or Nava absorbs the open spec | High for revenue | Contribute it to OSCER (see its issue #236); earn as implementer |
| No state buys before 2027 | High | Aim at the 2028 documentation rule instead |
| One person cannot run it | High at scale | One state, one plan, a few partners; consortium later |

What the four sceptical partners said:

- **Hospital privacy officer:** would start only with the state's written acceptance, a legal opinion and a security audit report. Review takes 6 to 12 months.
- **Hospital revenue lead:** would pay only per patient whose coverage is kept.
- **Food bank director:** would need a simple form, safe harbor and funding.
- **Civic tech program lead:** would champion it only if it is person-led and only helps.

### Version that survives

1. A partner-side adapter that feeds Emmy, OSCER or the state portal. It is not a separate network the state must buy.
2. Low-risk categories first: workforce program hours, pregnancy confirmed by a community health center, caregiver status.
3. Medicaid health facts sent directly by hospitals; SNAP and treatment facts only with the person's named consent.
4. One Maryland managed care plan as the paying pilot, which avoids state procurement.
5. Aimed at the 2028 documentation requirement.

### Tests, cheapest first

- [ ] Ask 3 state eligibility directors which exemption categories their own data cannot verify, and how large a share. It is wrong if no 2 of them name the same category.
- [ ] Ask 5 states, including Maryland, for a letter naming partner records as accepted proof. It is wrong if there are 0 letters by 2026-12-31 for 2027; then retarget 2028.
- [ ] Comment on the CMS matching notice by 2026-11-30, noting it names no partner or volunteer-hours source
- [ ] Ask the OSCER maintainers whether partner records belong in OSCER (their issue #236)
- [ ] Two hours with a health-privacy attorney on the 7 open questions: HIPAA payment scope, combined consent, partner certification, computer matching, state laws, tribal rules, partner liability

## Risks and the cheapest test for each

The riskiest assumption is that a state quality control unit will run an outside tool on case data. If that fails, option 1 fails. One conversation can test it before any build.

| Option | Riskiest assumption | Evidence today | Cheapest test |
| --- | --- | --- | --- |
| 1 Payment error re-check | A state quality control unit will load sampled cases into an outside tool | None yet | Show the recompute of the Ford sample case to one state quality control lead; ask what blocks a 30-case trial |
| 1 Payment error re-check | The calculation matches federal reviewers' math on real cases | Rules cite 7 CFR 273; no outside check | Run 20 cases through `src/calculation/` and [policyengine-us](https://github.com/PolicyEngine/policyengine-us); count the mismatches |
| 2 Work requirement check | A state will add a tool beyond Emmy and its current vendor | Emmy is free and CMS backed | Ask one Medicaid agency what Emmy does not cover |
| 2 Work requirement check | Payroll data shows hours as well as pay | Not confirmed | Read the Pinwheel and Argyle fields used in Emmy's code |
| 3 Fair hearing packet | Legal aid lawyers will trust and file a printed recompute | None yet | Give one clinic a packet for a closed case and ask if they would file it |
| All | The tool can hold real client data | No sign-in or roles yet (README) | Add sign-in and roles before any real case |

Two facts in this doc come from memory and need checking against the law: the H.R. 1 cost share by error rate and the Medicaid work requirement start date.

## Next steps

- [ ] Check the H.R. 1 SNAP cost share and Medicaid work requirement dates in the law text
- [ ] Run 20 sample cases through `src/calculation/` and policyengine-us; list every mismatch
- [ ] Compare qc\_platform `server/audit/chain.ts` with `src/audit/`; keep one
- [ ] Merge qc\_platform's SNAP rule cards with `rules/snap-fy2026.json`
- [ ] Book one call with a state SNAP quality control lead; demo the Ford case recompute
- [ ] Read Emmy's Pinwheel and Argyle adapters; sketch the plug-in to `employerRecordSource.js`
- [ ] Add sign-in and roles before any real data

## Sources

- [DSACMS/iv-cbv-payroll (Emmy)](https://github.com/DSACMS/iv-cbv-payroll)
- [DSACMS/iv-doc-uploader](https://github.com/DSACMS/iv-doc-uploader)
- [DSACMS/income-reporting-playbook](https://github.com/DSACMS/income-reporting-playbook)
- [navapbc/FFS-IncomeReportingToolkit](https://github.com/navapbc/FFS-IncomeReportingToolkit) and [Nava case study](https://navapbc.com/case-studies/facing-financial-shock)
- [navapbc/oscer](https://github.com/navapbc/oscer), [navapbc/its-log](https://github.com/navapbc/its-log)
- [18F/snap-js-api-prototype](https://github.com/18F/snap-js-api-prototype)
- [PolicyEngine/policyengine-us](https://github.com/PolicyEngine/policyengine-us)
- [codeforamerica/la-doc-uploader](https://github.com/codeforamerica/la-doc-uploader)
- [Code for America GetCalFresh verification research](https://codeforamerica.org/news/overcoming-barriers-how-getcalfresh-helps-applicants-submit-verifications)
- [GSA OES SNAP denial trial](https://oes.gsa.gov/projects/2310-decreasing-snap-denial-rates/)
- [Nextgov on USDA SNAP earnings verification, 2023](https://www.nextgov.com/digital-government/2023/11/usda-hopes-more-data-access-will-improve-states-snap-delivery/391839/)
- [7 CFR 273.2](https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-273/subpart-A/section-273.2), [42 CFR 435.948](https://www.ecfr.gov/current/title-42/chapter-IV/subchapter-C/part-435/subpart-J/section-435.948), [42 CFR 435.952](https://www.ecfr.gov/current/title-42/chapter-IV/subchapter-C/part-435/subpart-J/section-435.952)
- Vendors: [Argyle](https://argyle.com/government), [Truv](https://docs.truv.com/government/overview), [SteadyIQ](https://steadyiq.com), [The Work Number](https://www.theworknumber.com/socialservices)
- [Digital Benefits Network rules as code](https://digitalgovernmenthub.org/topics/digitizing-policy-rules-as-code/)
