# Open-Source Contribution Backlog

Nov 9, 2026 · @Graham

A running list of open issues in civic tech repositories that match your SNAP, Medicaid and rules-as-code work. Fixes are outlined only. Pick any worth doing and only those get built out. New finds are added as they turn up.

## Where to contribute

PolicyEngine is where your skills fit best: 299 open issues match your programs or states, and 229 of them are free to take. Nava's OSCER is second, with about 8 open policy issues on Medicaid community engagement. The other repositories have few policy issues, or are closed to outsiders.

| Repository | Takes outside contributions | Open matching issues | Notes |
| --- | --- | --- | --- |
| [PolicyEngine/policyengine-us](https://github.com/PolicyEngine/policyengine-us) | Yes, fork pull requests | 299 (32 assigned, 38 with a pull request) | Pull requests need YAML tests, a changelog entry and a matching rulespec-us note. Many recent issues are written for maintainers, so comment before starting. |
| [navapbc/oscer](https://github.com/navapbc/oscer) | Yes, welcomes "policy experts" | About 8 | Medicaid community engagement rules |
| [codeforamerica/safety-net-blueprint](https://github.com/codeforamerica/safety-net-blueprint) | Unclear | 2 | Work requirement rules with state overlays |
| [CatalaLang/catala](https://github.com/CatalaLang/catala) | Yes | 1 | Modeling exceptions to exceptions in law |
| [usds/medicaid-renewals-playbook](https://github.com/usds/medicaid-renewals-playbook) | Yes, CC0 | 1 | Make the playbook easier to skim |
| [DSACMS/iv-cbv-payroll](https://github.com/DSACMS/iv-cbv-payroll) (Emmy) | Yes, but each pull request must address an existing issue and must not be entirely AI-written | 0 | Watch for new issues |
| codeforamerica/vita-min, TheAxiomFoundation/rulespec-us | Probably closed to outsiders | n/a | Ask first |

## Top 10 best-fit issues

All are unassigned and have no open pull request. Effort is guessed from the issue text only.

| Issue | What the fix would be | Effort | Your fit |
| --- | --- | --- | --- |
| [PE #10728](https://github.com/PolicyEngine/policyengine-us/issues/10728) Maryland SNAP asset test | Count only cash and bank accounts for Maryland, per the Maryland SNAP Manual §200.41A | Small | SNAP, Maryland |
| [PE #9181](https://github.com/PolicyEngine/policyengine-us/issues/9181) Maryland TCA grant standard | Add the 2026-01-01 amounts from FIA IM 26-13 | Small | TANF, Maryland |
| [PE #10544](https://github.com/PolicyEngine/policyengine-us/issues/10544) Maryland PAA | Drop spouse deeming and cap imputed SSI per COMAR 07.03.07 | Medium | Maryland, SSI |
| [PE #9253](https://github.com/PolicyEngine/policyengine-us/issues/9253) Maryland SSP 2017 to 2019 | Fill in the state supplement amounts from the state plan | Small | Maryland |
| [PE #9389](https://github.com/PolicyEngine/policyengine-us/issues/9389) Noncitizen veteran exception | Add the veteran and active-duty exception from 8 USC 1612 and 1613 | Medium | PRWORA |
| [PE #8296](https://github.com/PolicyEngine/policyengine-us/issues/8296) COFA status under H.R. 1 | Add COFA as an immigration status for SNAP, Medicaid and ACA | Small to medium | PRWORA, H.R. 1 |
| [PE #9662](https://github.com/PolicyEngine/policyengine-us/issues/9662) ABAWD dates | Replace a fixed 2025-06-01 snapshot with each state's implementation date | Medium | ABAWD |
| [PE #8575](https://github.com/PolicyEngine/policyengine-us/issues/8575) Medicaid hardship exceptions | Add the optional hardship exceptions in 42 CFR 435.555 | Medium | Community engagement |
| [PE #10487](https://github.com/PolicyEngine/policyengine-us/issues/10487) DC TANF sanction date | Move the 25% sanction start to 2027-10-01 per D.C. Law 26-55 | Small | TANF |
| [PE #9541](https://github.com/PolicyEngine/policyengine-us/issues/9541) SNAP institution residents | Add the 7 CFR 273.1(b)(7)(vi) rule and its exceptions | Small to medium | SNAP |

## Nava OSCER issues

| Issue | What the fix would be | Effort |
| --- | --- | --- |
| [#714](https://github.com/navapbc/oscer/issues/714) (bug) | Record the $580 income path when income meets the rule | Small |
| [#845](https://github.com/navapbc/oscer/issues/845) | Add the organization to the duplicate check so distinct activities are not rejected | Small |
| [#846](https://github.com/navapbc/oscer/issues/846) | Handle activities that span several months, then apply the 80-hour test | Medium |
| [#476](https://github.com/navapbc/oscer/issues/476) | Set how long each exemption lasts | Medium |
| [#386](https://github.com/navapbc/oscer/issues/386) | Seasonal worker 6-month income average | Medium |
| [#385](https://github.com/navapbc/oscer/issues/385) | Reports that mix exempt months and activity months | Medium |
| [#373](https://github.com/navapbc/oscer/issues/373), [#236](https://github.com/navapbc/oscer/issues/236) | Plain-language hardship definitions; a table of exemptions and their data sources | Small to medium |

OSCER #236, mapping exemptions to data sources, overlaps the partner verification idea. It is a natural first contribution there.

## More PolicyEngine issues by program

| Program | Open matching issues | Examples worth a look |
| --- | --- | --- |
| SNAP | 54 | [#9157](https://github.com/PolicyEngine/policyengine-us/issues/9157) minor head of household earnings; [#10080](https://github.com/PolicyEngine/policyengine-us/issues/10080) Florida dividend exclusion; [#630](https://github.com/PolicyEngine/policyengine-us/issues/630) cite sources for BBCE; [#350](https://github.com/PolicyEngine/policyengine-us/issues/350) tests from QC data |
| Medicaid and community engagement | 76 | [#8270](https://github.com/PolicyEngine/policyengine-us/issues/8270) hardship design; [#10463](https://github.com/PolicyEngine/policyengine-us/issues/10463) postpartum month end; [#10513](https://github.com/PolicyEngine/policyengine-us/issues/10513) state pregnancy coverage including Maryland |
| TANF | 32 | [#9340](https://github.com/PolicyEngine/policyengine-us/issues/9340) disability gates in VA and DC; [#10488](https://github.com/PolicyEngine/policyengine-us/issues/10488) DC disregards |
| SSI and immigration | 95 | [#10481](https://github.com/PolicyEngine/policyengine-us/issues/10481) spouse deeming; 26 state supplement backfills such as PA, DE, DC |
| LIHEAP, WIC, tax and VITA | 42 | [#1462](https://github.com/PolicyEngine/policyengine-us/issues/1462) Maryland water assistance; [#1119](https://github.com/PolicyEngine/policyengine-us/issues/1119) Maryland EITC SSN rule |

The full list of 299 PolicyEngine issues is in /tmp/claude-0/-home-user/057dd959-659b-5466-b853-6e92a5a1af4c/scratchpad/policyengine\_us\_matches.csv, which lasts only as long as this session.

Not verified: last commit dates, some linked pull requests, and openfisca-us, which could not be searched.
