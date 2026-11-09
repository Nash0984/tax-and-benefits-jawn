# Master Findings: Benefits Tech Strategy

Nov 9, 2026 · @Graham

## Bottom line

Build two pieces of software first: a cited-rules MCP server that any AI assistant can call, and a partner adapter that feeds Emmy, OSCER or a state portal. Sell the engine test kit through testing firms for the nearest paying customer. Outside proof is what limits you, not capability. Your repositories hold 3 near-complete products and about 21,000 tests, 20,200 of them in JAWNmono1, the older and inactive copy, with no customers, no live data connections and no published open code (repository inventory, 2026-11-09). Every working route to a buyer runs through another organization.

Revised 2026-11-09 after an independent review. The review corrected the SNAP cost-share timing, narrowed the partner network claim and restored dropped software options.

## Software options, ranked

Prices are estimates from simulated buyers, not quotes.

| Rank | Option | Buyer or route | Price | Main competitor | Bet that kills it | Test by |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Cited-rules MCP server | Open source; navigators and AI assistants such as Code for America's Navigator | Free; builds standing | Code for America and Anthropic Navigator | Navigators accept under 70% of 50 cited answers | 2026-12 |
| 2 | Engine test kit | Subcontract to independent testing firms | $25k to $75k per state | PolicyEngine open rules | 0 of 5 firms and 1 state test lead agree to a pilot | 2026-12-09 |
| 3 | Partner adapter into Emmy, OSCER or a state portal | Managed care plan pilot; Cities Deliver | $50k to $150k pilot | CMS Emmy, Nava OSCER, Conduent | No state names partner records as accepted proof | 2026-12-31 |
| 4 | Exemption finder: check existing data before asking for proof | States still building, through incumbent subcontracts | $50k to $150k subcontract | Deloitte change orders, OSCER | State data already covers the exemption gaps | 3 director calls, 2026-12 |
| 5 | qc\_platform payment error re-check, with a free cost-share calculator as the way in | SNAP agencies working on FY2027 and later error rates | Not priced | Maximus SNAP accuracy tool | Fewer than 3 of 53 agencies ask for a demo | 2027-01 |
| 6 | SNAP benchmark for AI tools, on Hugging Face | Open source; funders and civic tech groups | Free | None found | You accept under 80% of generated test cases | 2027-01 |
| 7 | Rule change watcher | Eligibility system vendors | Subscription, not priced | Low | No vendor pays for a trial | Later |
| 8 | Tax credit housing income check | Property owners and managers | Not priced | Property management software | 3 managers report no income-check audit findings | Later |
| 9 | Fair hearing packet | Legal aid offices | Low | None found | Legal aid will not file a printed recompute | Later |

## Master findings

Ten findings hold across all sources.

**1. Much is built, little is proven, and the same idea is built several times.**

- Partner verification exists 3 ways: the signed spike, Partner Change Reporting and the JAWN certification service.
- Income verification exists in 4 places.
- Hash-chained audit logs exist in 2 places.
- jawnarch marks all 8 product surfaces "blocked" until pilot evidence exists.
- This session added a duplicate: the ABAWD spike.

*Meaning: merge before building, and keep one asset list.*

**2. The rules are proved consistent, but their citations are unverified.**

- 118 rules are proved with Z3 for internal consistency.
- ABAWD rule file citations were checked against the law text on 2026-11-09: 16 are corrected and verified, and 3 stay open. The age maximum: the statute reads "over 65" in 4 sources, while the FNS memo and 5 of 6 states checked apply 18 to 64 and Georgia says 18 to 65. State implementation dates were not checked state by state. The Indian definitions were not read. qc\_platform's rule values are placeholders by its own README.
- JAWN and the 2025 playbook still carry exemptions H.R. 1 removed.
- A hand re-computation of PolicyEngine's rules matched the income-verification-screens calculation on 20 cases and all 82 parameter values. A $1 rounding difference in 1% to 5% of random cases is a State option under 7 CFR 273.10(e)(1)(ii), not an error.

*Meaning: verify before publishing, or the rules undercut the credibility they are meant to build.*

**3. Your edge is cited, defensible decisions and state experience.** Competitors have more engineers. Nava has 765 staff (Crustdata, 2026-11), and Maximus launched a SNAP accuracy tool in January 2026. *Meaning: compete on accuracy and explanation, not platform size.*

**4. Federal clocks set each window, and two earlier readings were wrong.**

- **Medicaid community engagement:** applies to coverage from 2027-01-01 (CMS-2454-IFC). CMS can grant a state a good-faith exemption, first for up to 6 months and then in extensions, ending no later than 2028-12-31 (Sec. 71119; 42 CFR 435.560(c)). Some states are therefore still building through 2027 and 2028.
- **Documentation before 2028:** states may already accept documentation (435.557(b)(2)(i)).
- **Documentation from 2028-01-01:** required "whenever documentation is reasonably available" where the state lacks reliable information of its own.
- **SNAP cost share:** for FY2028 a state elects its FY2025 or FY2026 error rate, and both years are over. From FY2029 the share uses the rate from 3 years earlier, so FY2029 uses FY2026 and FY2030 uses FY2027. The state share is 0% under a 6% rate, 5% from 6% to under 8%, 10% from 8% to under 10%, and 15% at 10% or more. A state whose FY2025 rate times 1.5 reaches 20% starts in FY2029, and the same test on its FY2026 rate starts it in FY2030. The FY2027 rate, a year that began 2026-10-01, is the first a tool can still lower; it sets the FY2030 share (H.R. 1 Sec. 10105, text confirmed; the statute has no "lesser of" option, and a lawyer should confirm how the two delay tests combine).
- **SNAP administration:** the federal share fell to 25% on 2026-10-01 (H.R. 1 Sec. 10106).

*Meaning: aim payment error tools at FY2027 and later rates, and aim partner verification at states still building and at the 2028 rule.*

**5. Direct state sales are closed to a one-person firm for now.** Buyers cited no StateRAMP authorization, no past performance, key-person risk and long procurement and federal funding cycles. *Meaning: design every offer for an intermediary: a testing firm, an incumbent, a managed care plan, a city or an open-source project.*

**6. Money is moving, but free and incumbent offers crowd the obvious products.**

- Up to $38M in SNAP Earnings Verification grants runs to 2028-09-30.
- Work requirement change orders cost $1.6M to $33M per state (one news report).
- Vendors pledged $600M+ in free or discounted tools (one web source).

*Meaning: target the gaps the free tools leave.*

**7. The test kit sells first; the partner adapter lasts only through relationships.**

- The test kit needs no personal data and is easy to copy.
- The partner record format itself is easy to copy. CMS or Nava could absorb the spec.
- What a rival cannot copy quickly is signed relationships with partners and states.

*Meaning: earn as the implementer, not as the owner of the format. Phase 3 starts only after one state names partner records as accepted proof.*

**8. Giving the rules away costs little and builds standing.**

- PolicyEngine's open rules cap what closed rules can earn.
- The Beeck Center's 2025 study found no US agency publishes its eligibility code.
- PolicyEngine has 299 open issues across your programs, 229 of them free to take. OSCER's contributing guide invites policy experts.

*Meaning: publish rules, tests and the record format; keep partner records, the registry and pooled results private.*

**9. Partner verification has the strongest policy case, and an open research gap.**

- Arkansas: 18,000 lost coverage while over 95% met the rule or were exempt.
- Georgia Pathways: $54.2M on administration against $26.1M on care.
- No study has evaluated verification sent by partners.
- HIPAA plausibly allows hospital-to-Medicaid flows as "payment" under 164.501 and 164.506; a lawyer should confirm.
- Hospital presumptive eligibility is a precedent for partner findings the state must accept.

*Meaning: it is a fundable pilot, with civic tech support only if the person starts each request and records only help.*

**10. Funding fits pilots, not products.**

- Cities Deliver: $500K to $2M, due 2026-11-29, with a Seed track of $500K to under $1M for a first city pilot. One aggregator reports a city letter is required; to confirm in the official FAQ.
- PBIF: next call not announced.
- A $1.2M PBIF award was announced 2025-12-30 for the Maryland work you contributed to in a previous job. Per you, it is not live for you. Building a better version of that technology is on the table, and PBIF's next call is a possible funder.

*Meaning: settle who owns the Maryland-era work before reusing any of it, then watch PBIF's next call.*

## Two tensions, settled

| Tension | Resolution |
| --- | --- |
| Sell first or build what lasts | Sequence: the test kit and open rules earn money and standing in 2027; the partner adapter follows once a state accepts partner records |
| Partners push proof or the state pulls it | The person starts it with one revocable consent; partners then send directly; records only exempt or add hours, never flag failure |

## Consolidation plan

Build on qc\_platform. It has 343 commits, Postgres, an audit chain that a database trigger enforces, and the most detailed rule format. Port the partner record format from income-verification-screens, and the JAWN pieces that run in operations. The merge leaves one rules format, one audit chain, one partner record format and one income adapter interface. These live in qc\_platform plus one public repository.

| Area | Versions today | Base | Port from the others |
| --- | --- | --- | --- |
| Partner verification | 4: income-verification-screens, JAWN, a diverged copy in jawnarch, and a deployed demo on Vercel | income-verification-screens record format and signatures | JAWN data-agreement gate, rate limit, monthly cap, staff queue; fraud score only to order the queue |
| Income verification | 4: income-verification-screens, qc\_platform, JAWN, apsllccode demo | qc\_platform income, wage and employer modules | JAWN payroll and IEVS adapters and their 86 tests; the IVS calculator as equivalence tests |
| Audit log | 4 hashing methods; JAWN's live rows are not actually chained | qc\_platform `chain.ts` | The IVS verify result; per-tenant chains from the VITA app |
| Rules | 6 places, including 38,816 lines of qc\_platform rule JSON | qc\_platform rule format and engine | IVS fiscal-year and ABAWD files, the `verified` and `removedExemptions` fields; JAWN's open SMT2 spec as the export format |
| Medicaid community engagement | JAWN, with 2 copies of the ex parte sweep | JAWN, after fixes | 114 tests |

Conflicts to fix first:

- JAWN still lists veteran, homeless and former foster youth as SNAP exemptions, in both copies.
- JAWN's Medicaid exemption list uses a child under 6, but P.L. 119-21 Sec. 71119 covers a caretaker of a child 13 and under, and adds Indian, Urban Indian and California Indian people and veterans with a total disability rating.
- Licenses differ: JAWN is MIT, qc\_platform proprietary, income-verification-screens unlicensed. Pick one for each open package.
- Money is in whole dollars in income-verification-screens and in cents elsewhere.

Target layout:

- **A public repository, for example policy-commons:** rules, rule schema and validator, the audit chain library, the partner record format with signing and the OpenAPI spec, the consent schema, and synthetic test cases.
- **qc\_platform, private:** the partner registry, records and queue, income adapters, federal data adapters, work requirement services, consent records and pooled results.

Order of work:

1. Use the jawnarch copy as the JAWN source (about 90% confident from commit history: JAWNmono1 has had no core code change since 2026-06-14 and its own commit calls it an "unused repo", while jawnarch has 365 commits since 2026-10-10). Port back from JAWNmono1 the tests (about 19,800 cases), the 26 background job and scheduler files, and the seed scripts, then archive JAWNmono1, og2 and ogqc1 (small to medium).
2. Fix the exemption lists (small).
3. Build the rules package with equivalence tests (medium).
4. Build the audit chain package (medium).
5. Build the partner record format package (medium).
6. Build the partner service inside qc\_platform (large).
7. Build the income adapter interface (large).
8. Port the Medicaid services (medium).
9. Retire the duplicates and mark the demos as demos (small).

## Strategy

&#91;embedded content: strategy roadmap · 3 phases, 2 gates, 3 federal deadlines\]

Phase 1 needs no buyer, only your time, and includes building the cited-rules MCP server. It produces the published rules and the merged code the later phases depend on. Phase 2 starts only once the rules are verified, and phase 3 only once a paying pilot or grant exists. The 2027 Medicaid deadline is shown for context: the evidence says not to chase it.

## Smallest working versions of the software ideas

The first build should be a cited-rules MCP server, a service any AI assistant can call. It is cheap, runs on rules you already have, and puts your work in front of AI tools like Code for America's Navigator in phase 1. Each idea below is cut to one task that runs often, has a checkable right answer and does little harm when wrong. Each also names one bet that can fail and what happens when the software is unsure.

| Idea | The one task | Bet that can fail | When unsure |
| --- | --- | --- | --- |
| Cited-rules MCP server | Answer one SNAP rule question for a caseworker, navigator or AI assistant, with the rule and its citation | Navigators accept the cited answer without looking it up again in at least 70% of 50 questions | No citation, no answer: it says so and points to the policy manual section |
| Partner adapter for food banks | Turn a volunteer sign-in sheet (spreadsheet or photo) into hours records; staff approve each row before signing | Food bank staff approve at least 80% of rows unchanged and spend under 10 minutes a week | Unclear rows go to a manual entry form; nothing is signed without a person |
| SNAP benchmark for AI tools | Generate test questions with answers from the cited rules; you accept or fix each | You accept at least 80% of generated cases unchanged, so it can scale to 56 jurisdictions | Cases you reject are dropped and the rule is flagged for review |
| Engine test kit | Run a set of households through a vendor's engine and the cited rules; list the differences | One testing firm finds a real defect in one change order | Not an AI agent: it is fixed logic, which is right for a test |
| Pay stub check | Read pay stub fields and check the arithmetic | Caseworkers accept fields above a confidence threshold at least 90% of the time | Low-confidence fields go to the caseworker with the image crop |

The pay stub check affects benefit amounts directly, so it comes later. The engine test kit stays as plain logic, because a test should not depend on a model. The cited-rules server and the food bank adapter are the two to build first. The server goes in phase 1, and the adapter is the start of phase 3.

## Next actions

- [ ] Settle with a lawyer who owns the Maryland-era work and what you can reuse in a new version
- [ ] By 2026-11-29: decide on a Cities Deliver Seed bid with Philadelphia for the partner adapter; confirm LLC eligibility and the city letter
- [ ] By 2026-11-30: comment on matching notice 2026-22015, a combined eligibility notice that lists Medicaid community engagement as a purpose, noting that its data sections name no partner or volunteer-hours source (read the full text first)
- [ ] Ask 3 state eligibility directors which exemptions their own data cannot verify
- [ ] Offer the test kit at no cost to 5 independent testing firms and 1 state test lead; it is wrong if none agree by 2026-12-09
- [ ] Consolidate on qc\_platform, starting with steps 1 and 2 of the consolidation plan
- [ ] Ask a lawyer whether the statute's "over 65" binds against FNS's 18 to 64; scan the repositories for secrets; then publish the rules, tests and record format (pull requests 2 and 3 hold the verified rule file and the notes)
- [ ] Build the cited-rules MCP server and test it on 50 navigator questions
- [ ] Add sign-in and roles before any real data touches the software
- [ ] Put a pooled, de-identified results clause in the first pilot contract
- [ ] Book two hours with a health-privacy attorney on the partner verification questions
- [ ] Side task: pick issues from the [Open-Source Contribution Backlog](https://claude.ai/artifact/33YnjWtHmSF2hzMbjTtvyk)

## Open questions

- Who owns the work you did on the Maryland proposal, and what can you reuse?
- Which exemption categories can states not verify from their own data, and how large a share are they?
- Will any state name signed partner records as accepted proof?
- Does community engagement count as HIPAA "payment"? Can one consent cover Medicaid, SNAP and treatment records?
- How do the two delay tests in Sec. 10105 combine for a state that meets both?

## Still unverified

- qc\_platform rule values, and 3 open ABAWD items: the age maximum, state dates and the Indian definitions
- Change order figures and the $600M vendor pledge
- Whether CMS has granted any state a good-faith exemption, and for how long
- LLC eligibility for Cities Deliver and PBIF
- All price ranges

## Sources

- Working docs: [Income Verification Tool: Brainstorm and Options](https://claude.ai/artifact/HZNWby1QFrVFY15WqrvjQx); [Open-Source Contribution Backlog](https://claude.ai/artifact/33YnjWtHmSF2hzMbjTtvyk)
- Your work: repositories qc\_platform, JAWNmono1, jawnarch, og2, ogqc1, apsllccode and income-verification-screens; artifacts "Partner Change Reporting" and "JAWN: full scope"; Drive files "ABAWD Exemption Forms and Processes" and "per-work-portfolio.md"
- Law: [H.R. 1, Public Law 119-21](https://www.congress.gov/bill/119th-congress/house-bill/1); [CMS-2454-IFC](https://www.federalregister.gov/documents/2026/06/03/2026-11094/medicaid-program-community-engagement-requirement-for-certain-individuals); [7 CFR 273.24](https://www.law.cornell.edu/cfr/text/7/273.24); [45 CFR 164.501](https://www.law.cornell.edu/cfr/text/45/164.501); [45 CFR 164.506](https://www.law.cornell.edu/cfr/text/45/164.506); [42 CFR 2.31](https://www.law.cornell.edu/cfr/text/42/2.31); [42 CFR 435.1110](https://www.law.cornell.edu/cfr/text/42/435.1110)
- Error rates: [USDA FY2025 SNAP payment error rates](https://www.usda.gov/about-usda/news/press-releases/2026/06/24/usda-announces-fy-2025-state-payment-error-rates-snap)
- Research: [Sommers 2020](https://consensus.app/papers/details/44f519e6847f5acfbf5ea4d3eed11657/); [Herd et al. 2025](https://consensus.app/papers/details/6dc689c3321c5baab7964c0a87e65536/); [ProPublica on Georgia Pathways](https://www.propublica.org/article/georgia-pathways-medicaid-work-requirement-gao-report)
- Market: [Maximus](https://washingtonexec.com/2026/01/maximus-launches-ai-tool-to-help-states-improve-snap-accuracy); [Code for America and Anthropic](https://codeforamerica.org/partner-with-us/anthropic/); [Nava OSCER](https://github.com/navapbc/oscer); [CMS Emmy](https://github.com/DSACMS/iv-cbv-payroll); [Cities Deliver](https://www.rockefellerfoundation.org/news/rockefeller-openai-50-million-partnership-cities-improve-public-services-ai)
