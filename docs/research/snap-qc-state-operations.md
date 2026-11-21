# How states run SNAP quality control

**Part I of the U.S. safety-net technical evidence review · 20 November 2026**

This report is a dated research synthesis. It is not a legal opinion, a state-by-state certification of compliance, or a description of features deployed in `qc_platform`.

Read with [Part II: U.S. safety-net procurement and rules-as-code evidence](safety-net-procurement-and-rules-evidence.md), which extends the scope to Medicaid and CHIP and cross-references the internal strategy and requirements records.

## Executive summary

**A state SNAP quality control system does two jobs that must not be confused.** It runs the official, statistically selected review of active SNAP cases and negative actions, and it turns what those reviews reveal into changes in eligibility operations. Eligibility workers and their supervisors can prevent mistakes before issuance; QC reviewers and their supervisors independently reconstruct and document sampled cases after the fact. The two teams should share lessons and authorized evidence, not permissions or decision authority. [1](#r01) [2](#r02) [5](#r05) [14](#r14)

**The state documents show why this is more than a supervisor queue.** Kansas documents how its eligibility system produces the monthly sample frames. California’s FY 2026 trial moved some active reviews from counties to the state without moving negative reviews or county quality assurance. Delaware described the need to replace spreadsheets, mail merge, and separate task lists with software that can follow work through federal review. Arkansas documents ongoing QC and second-party case-review operations alongside separate technology initiatives. These are different kinds of evidence: a sampling plan, an operating directive for a trial, a statement of need, and an agency progress report. [9](#r09) [10](#r10) [11](#r11) [12](#r12)

**The highest-value design is an accountable handoff, not an automatic decision.** Carry the sampled action, evidence, rule version, calculation, review reason, and next owner through the workflow. Distinguish a machine flag from a person's verified finding, state approval from an upload, and an upload from a federal response. Track whether an accuracy intervention catches meaningful errors without increasing late benefits, unnecessary verification or incorrect denials. Research supports trying targeted review, but does not show that any model or state configuration can be copied nationwide. [3](#r03) [6](#r06) [16](#r16) [17](#r17) [18](#r18)

## Chapter 1. What was reviewed and how to read the evidence

The Digital Government Hub was the starting point, not a substitute for the underlying documents. Discovery screened every result page returned in seven overlapping scopes: searches for **SNAP**, **quality control**, **payment accuracy**, and **payment error rate**; the **SNAP program** and **Payments** collections; and the library filtered to **H.R. 1 implementation**. The pass covered **72 pages and 835 card appearances, representing 450 distinct Hub URLs**. Some URLs appeared more than once, including within a collection; the register preserves their source collections. Seventeen entries were flagged as direct matches by title or description, including duplicate listings and a topic overview; other related entries guided targeted reading. Screening a listing is not the same as reading or endorsing its underlying document. [28](#r28)

Substantive review followed the underlying authorities, state documents, and research behind the direct matches, as well as the full set of 18 pages under the U.S. Digital Response SNAP playbook index. Additional agency sources filled gaps the Hub listings alone could not answer: federal reporting, independent review, sampling mechanics, state-specific workflow, corrective action, and the boundary between optical character recognition and decision automation. Citations identify the original author or issuing agency, not the organization that happened to host a copy. The separate discovery register preserves the full screened set, including records that were outside scope or not described as relevant. [2](#r02) [7](#r07) [9](#r09) [14](#r14) [27](#r27)

The report distinguishes **law and regulations** from **agency instructions and guidance**, **state operating records** from **procurement requirements**, and **evaluation results** from **research hypotheses or projections**. It does not claim a census of every unpublished state manual, every Hub item on unrelated programs, or a view inside authenticated SNAP-QCS. Some states in the research are deliberately anonymized; do not guess their identities. Guidance and model assets change, so record the actual issue date, applicable review period and model release whenever using them in production.

## Chapter 2. The official process: from a sample to a federal result

### 2.1 Two samples answer different questions

The active sample asks whether households that received SNAP were eligible and got the correct allotment. The negative sample covers selected denials, suspensions or terminations and asks whether the action and required procedures were correct. The forms and denominators are different. Active reviews use the FNS-380 worksheet and FNS-380-1 review schedule; negative reviews use FNS-245 with supporting documentation. The official **payment error rate (PER)** captures overpayments and underpayments among the active reviews; the **case and procedural error rate (CAPER)** measures negative actions and their procedures. A size-of-dollar-error dashboard is not a substitute for CAPER. Neither a payment error nor an algorithmic flag is evidence of fraud by itself. [1](#r01) [2](#r02) [4](#r04)

The proper place to use risk ranking is a separately identified eligibility QA or follow-up workload, not the federally governed sample. A selected household cannot be replaced simply because a case is hard to review. Preserve the universe, sample month, sample type, selection method, action identifier and disposition; keep the reason for an exclusion or an incomplete review rather than dropping the record. A negative action needs its own event identity: the same household may have separate sampled actions. Kansas’s plan makes these distinctions concrete in an actual eligibility-system extract. [1](#r01) [2](#r02) [9](#r09)

### 2.2 What a completed review actually contains

The review ties the original authorized action or benefit to what should have happened under the rules and circumstances that applied. A QC worker assembles the certification record, household interview and other authorized evidence, reconciles discrepancies, documents calculations and records the reasons for the outcome. The sample month, certification month, facts relevant to each element, and first or second comparison are not interchangeable. The 2026 release of the FY 2027 Handbook 310 clarifies, among other things, that the reviewer must not start the field investigation until the sample month ends and describes when Comparison II is warranted. Use the handbook's actual directed branches and exceptions, not the simplified comparison summary in a workshop slide. [1](#r01) [2](#r02) [18](#r18)

Federal guidance generally calls for disposition and release within **115 days after the end of the sample month**. That is not the SNAP application decision clock, and it is not a deadline for treating a household as ineligible because evidence is late. Track agency processing and case-specific deadlines separately. The dollar threshold for counting an otherwise qualifying error must be tied to the review fiscal year: USDA lists **$57 in FY 2025, $58 in FY 2026 and $59 in FY 2027**. Cases found wholly ineligible are treated separately under the governing rule and handbook. Do not delete underlying errors from the audit trail merely because they do not contribute to the published rate. [1](#r01) [2](#r02) [4](#r04) [6](#r06)

### 2.3 Supervisory clearance, transmission and federal response are separate

The USDA study describes state QC reviewers sending files to a supervisor or coordinator for second-party review. Some did it electronically, with progress, case records, evidence and worksheets visible together; others used paper. A large majority of surveyed managers reported second-party review for all cases, but some states added a further level for particular dispositions. That is observed state practice, not a basis for declaring that federal law prescribes one universal supervisor title, signature or approval chain. Handbook 310 § 154.6 does provide a substantive standard: if second-party review is used, record substantive changes and do not give only error cases additional scrutiny or change findings to hide an error. [2](#r02) [7](#r07)

The state then releases the required records through SNAP-QCS; federal reviewers review a subset of state-reviewed cases. The public USDA page gives access instructions, forms and an upload schema; the system directs authorized users to the User Guide and Upload Guide after sign-in. It does not provide public proof of the signed-in interface or certify a file generated by `qc_platform`. Distinguish **reviewer completed**, **state clearance**, **file approved**, **state recorded a send**, **federal receipt or response verified**, and **federal finding resolved**. Those labels are a product recommendation, not a claim about the federal system’s status names. [1](#r01) [2](#r02) [3](#r03) [7](#r07)

## Chapter 3. State technical documents: different implementations of the same obligation

### Kansas: reproducible sampling and an upstream supervisor check

The FY 2025 Kansas plan describes taking active and negative case frames from the Kansas Eligibility Enforcement System (KEES), retaining documentation of the universe and frame, and using a systematic random selection with a random start and interval. That is evidence for a repeatable extract-and-sample interface: it should be possible to explain why every record was present and why a case was selected. A separate USDA evaluation describes Kansas using written instructions to trigger an **eligibility worker supervisor** second check under a defined combination of case characteristics. That check is not the official sample. Kansas legislative testimony describes additional system investments as proposals and funding needs, not as evidence all were deployed. [9](#r09) [16](#r16)

### California: state and county roles can change without changing the review type

CDSS All County Letter 25-91 describes a trial for the rest of FY 2026 starting with the December 2025 sample. CDSS took over federally required **active** reviews ordinarily done by 18 performance measurement counties; Los Angeles County was excepted. County staff continued state-sample active reviews, negative reviews, and QA. The letter contemplated evaluation at fiscal year-end; it does not show that the trial continued after FY 2026. California’s chaptered SB 146 separately authorized time-limited measures addressing CalFresh payment accuracy and called for stakeholder consultation, legislative reporting and protection of beneficiary access. These documents support effective-dated allocation, state and county operating views, and explicit distinctions among samples; they do not justify an unrestricted statewide supervisor grant. [10](#r10) [13](#r13)

The 2026 CDSS-commissioned Westat report adds a technical diagnosis rather than just describing governance. It combined FY 2022–2025 QC data, 99 case reviews in 10 counties, process observation, and a survey of 155 recipients. For FY 2024–2025, the four principal categories—earned income, unearned benefit income, shelter and utilities, and household composition—accounted for more than three-quarters of error dollars. It found problems such as data matches not incorporated before certification, inconsistent interviews, guidance spread across documents, and fragmented ownership of verification tasks. The practical design response is not “collect more proof”: make existing evidence visible and actionable at the right moment, make it clear who owns follow-up, and measure access and timeliness as well as accuracy. The reported shares describe California’s data and should not be applied as national weights. [15](#r15)

### Delaware: a strong requirements analogue, not a deployed system demonstration

Delaware DHSS reported managing QC with Excel, Word/mail merge, PDF tools, individual lists and shared files. Its request for information sought assignment of active and negative cases to Level I and II reviewers, real-time status through regional office approval, alerts, communications and role-based control. The vendor Q&A said the would-be workflows could differ by reviewer level and that performance dashboards should be visible only to supervisors. It also said that a case-management system was not in use at that time. This is the closest public statement of the software need: connect people, case evidence, handoffs and external milestones in one work record. It is not an award notice or basis for copying Delaware’s role policy into other states. [11](#r11)

### Arkansas and Virginia: separate operational controls from modernization plans

Arkansas DHS’s August 2026 legislative exhibit explains active and negative reviews, state sampling and lag in federal results. It separately describes large-scale second-party checks as an error-prevention strategy and lists both implemented automation and planned enhancements. The separation matters: a supervisor’s review of an eligibility worker and a sampled QC review are not the same event, even if both uncover earnings mistakes. Virginia’s 2025 executive directive and agency briefing similarly document a statewide initiative to reduce benefit-processing errors. They show leadership and workforce responsibilities, not the design of a signed-in QC product. [12](#r12) [19](#r19)

## Chapter 4. Preventing errors upstream without reducing access

USDA’s *Keys to Payment Accuracy* recommends combining root cause analysis, QA, staff training, workload management, technology, policy choices and corrective action. Its timeliness supplement makes the tension explicit: a second check can help, but checks that become a backlog may delay food assistance. The U.S. Digital Response playbook, informed by work with eight states, identifies concrete points of failure: a household reports a change but nobody owns it; a worker must reconcile several systems by hand; a review lesson does not reach the frontline; a notice does not explain what the household must do. Code for America similarly recommends measuring interventions separately, improving worker tools and making applications and notices clearer. These are practical approaches and design hypotheses, not guarantees of lower PER. [5](#r05) [6](#r06) [14](#r14) [23](#r23)

There are useful technical precedents for narrowing, not broadening, automation. USDA’s February 2025 memo describes Kentucky using OCR to scan verification documents and giving a merit worker the task of assigning the document to a case; Georgia uses robotic process automation to prepare some recertifications and flag mismatches, followed by a merit worker’s review and recertification; and Illinois routes incomplete or changed periodic reports to a worker. These are examples described in federal guidance, not a finding that the same technique is automatically authorized for a different state or purpose. The memo distinguishes ordinary functions, major changes that require notice and reporting, and advanced uses that require review and approval before implementation. For a proposed pilot, confirm the current guidance and the precise use with the responsible agency and regional office; do not infer that calling a tool “advisory” resolves that question. [20](#r20)

A separate public case study describes an anonymized state that routes eligible cases to a lead worker at the point of finalization. The lead completes a short checklist and returns the case to the eligibility worker for correction or finalization. The authors report that this usually took less than a day. Their estimated reduction from expanded targeting was modeled from historical data, not an observed causal result. The useful pattern is a bounded check with a named owner, rapid return, and a way to see if the interventions actually help. Where evidence rules permit alternatives, use existing data or accept the appropriate alternative rather than requiring another upload because the tool found uncertainty. [14](#r14) [21](#r21) [22](#r22)

## Chapter 5. Risk models and root cause analysis: useful evidence, real limits

The USDA risk assessment evaluation found tools ranging from Word checklists to eligibility-system rules. Among tested tools, Kansas and Missouri had greater specificity (95% and 91%), but low sensitivity; Rhode Island showed the reverse tradeoff. For Minnesota, one comparison model estimated a 1.4 percentage-point reduction after implementation, but the report’s independent run-chart criterion was not met. One state's statistical result is not a universal effect or proof that adding a tool will reduce a given state’s rate. Wisconsin’s use of a workload cap and Connecticut’s use of post-issuance QA illustrate why the same flag can lead to different operations. [16](#r16)

The Better Government Lab’s public-data brief is a starting point for local replication. Using public QC data for 2017–2023, the authors identify candidate features such as the share of maximum allotment and shelter relative to gross income. Their result on traditional employment versus self-employment is exploratory and they seek confirmation with fuller state data. The underlying file used by the public viewer excludes households found entirely ineligible; it also cannot stand in for the negative-action sample. The workshop records different targets: over-threshold errors, any error, actionable errors, and dollars prevented per hour of review. These are different objectives, not interchangeable model scores. [17](#r17) [18](#r18) [24](#r24)

There is reusable external material beyond papers. The Lab’s **Error Viewer** exposes error pathways, severity, demographics and customizable tables; its **state flagging workbooks** are available in a versioned public release. The Hub’s two Error Viewer entries point to a related public resource, not two independent case systems. The workbook release was verified at `v2.8.1`; individual files were not audited, and pretrained rules should not be imported as eligibility policy. The right comparison is against a simple baseline, tested on the agency’s fuller data using later time periods, policy-version-aware labels, and only facts available at the moment a flag would be generated. Track precision, recall, error dollars caught and missed, time spent, cases incorrectly flagged, and results by relevant groups. For candidate rules, check that the reason shown to staff is specific and contestable and cannot by itself generate an adverse action. [16](#r16) [17](#r17) [18](#r18) [20](#r20) [24](#r24)

Survey evidence shows how much activity is underway, not how effective it is. The Urban Institute and APHSA survey drew responses from 39 state agencies; 16 said they were implementing high-risk flagging and another 15 were considering it. The survey combined states using tools and states only considering them in some figures and used different respondent counts for different questions. APHSA’s companion overview and Beeck’s seven-state interviews identify workforce, procurement, existing systems and funding as constraints. A shared dashboard can expose those constraints; it cannot substitute for staffing or authority. [25](#r25) [26](#r26)

## Chapter 6. Accountability, cost and corrective action

Public Law 119-21 §§ 10105–10106 introduces two different fiscal changes. Under the enacted text, ordinary benefit cost-sharing starts in FY 2028, with state shares of **0%** below 6% PER, **5%** from 6% to below 8%, **10%** from 8% to below 10%, and **15%** at 10% or above. FY 2028 allows the FY 2025 or FY 2026 rate election; the law specifies a three-year lookback for FY 2029 onward and separate deferral conditions where the FY 2025 or FY 2026 rate multiplied by 1.5 reaches 20%. Administrative reimbursement is separate: § 10106 changes the general federal share from 50% through FY 2026 to 25% from FY 2027. The Senate committee’s subsequent proposal to delay or revise benefit cost sharing is a proposal in the records checked, not the rule applied here. Use official published rates and legal versions, not a local dashboard’s interim rate, for state exposure. [4](#r04) [8](#r08)

Corrective action is not the same as closing one case. USDA's corrective action guidance emphasizes diagnosing the deficiency, setting ownership and milestones, monitoring measures, and validating whether the change addressed the cause. A mechanism that simply marks training “delivered” cannot prove it reduced errors; a mechanism that counts fewer completed reviews cannot prove improving accuracy. Keep the denominator and stage visible. Track underpayments, overpayments, negative-action correctness and completion alongside timeliness, access, client burden and reviewer workload. Use the data only for its authorized purpose; narrow case fields to the viewer’s role and agency and keep audit data and aggregate reports appropriately restricted. [1](#r01) [4](#r04) [5](#r05) [6](#r06) [27](#r27)

## Chapter 7. What this means for `qc_platform`

### Keep one workflow connected without collapsing distinct responsibilities

Start at the sample import, not the supervisor’s queue. Preserve the source case and action, sample provenance, underlying record, as-of dates and rule versions. Make the state QC reviewer’s work resumable across evidence collection, calculations and documented findings. Show the QC supervisor the same evidence with explicit review rights, who made the first finding, what was returned, and what changed on resubmission. Let state transmission staff work from a frozen, versioned file; keep transmission and federal response as separate records. Make confirmed findings available through scoped follow-up, training and corrective-action channels without giving eligibility staff the ability to change frozen QC findings. [1](#r01) [2](#r02) [3](#r03) [7](#r07) [9](#r09) [10](#r10) [11](#r11)

### Give the eligibility supervisor a different set of work

An eligibility supervisor needs pre- or post-authorization QA, reassignment, coaching and escalation tied to the original eligibility action, not a role copied from state QC. Show that an item is a **QA lead, a policy check, or an official QC finding** so staff know how to respond. Reuse existing case evidence and interface components where the agency authorizes it. For document intelligence, preserve the original, point to the relevant evidence, allow users to correct extracted facts, label uncertain values, and keep the approved human decision and its rationale distinct. Do not require a household to resubmit evidence already available and legally adequate. [6](#r06) [14](#r14) [15](#r15) [20](#r20) [21](#r21) [22](#r22)

### Use real screens for the right comparison

There is a directly relevant state visual: the USDA risk assessment study’s Connecticut Case Review List (figure 3.2, p. 30) shows the actual kinds of fields used by **eligibility QA supervisors**—application date, benefit amount, earnings, deductions, office and worker—and documents return to the original worker. It uses example data and is not the signed-in **official QC** interface. The public CMS SMERF training deck shows how a related case-review operation displays missing evidence, pending days, the due date, and what was requested (slide 70). Borrow that clarity for pending items, not the Medicaid review vocabulary or its roles. Test the SNAP design on a complete active case, a negative action, a returned review, a reopened case, and a later regional finding. [3](#r03) [16](#r16) [29](#r29)

### Separate existing work from the next implementation proof

The inspected `qc_platform` working copy has changes for a unit-scoped QC review queue, clear/return actions and explicit recording of an external send. That work was tested on a signed-in fixture but is not evidence of a live or merged deployment, a validated SNAP-QCS upload, a verified federal response, or an integrated eligibility supervisor workflow. The operating acceptance test is broader: take both an active and a negative example through the applicable sample, evidence, review, transmission, and resolution steps with named role boundaries; prove the audit records return the right case to the right owner. Validate imports and exports with program staff using the actual authorized interfaces before relying on them. The evidence warrants building a connected system; it does not warrant claiming one already exists.

## Chapter 8. Boundaries of the findings

No public source reviewed here gives a complete, current inventory of deployed state QC software, confidential procurement responses, or authenticated federal screens. Published documents vary in date and purpose, and several reporting sources use different samples, years and denominators. The Hub and its linked direct sources establish a strong operational comparison, not a comprehensive audit of 50 states, the District of Columbia and the territories. Additional evidence that could change the design includes a current state role matrix, an approved state sampling plan and report calendar, a redacted accepted upload and return file, and examples of county–state or state–federal exception handling. The durable source list below distinguishes where the evidence came from so those gaps can be resolved without repeating this search.

## References

<a id="r01"></a>
**[1] United States, Electronic Code of Federal Regulations.** [7 CFR Part 275, Subpart C: Quality Control Reviews](https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-275/subpart-C), especially §§ 275.10–275.14; also [Part 275, Subpart D: Corrective Action](https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-275/subpart-D), and [§ 272.1(c), disclosure](https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-272/section-272.1#p-272.1(c)). Regulations; checked 20 November 2026.

<a id="r02"></a>
**[2] U.S. Department of Agriculture.** (17 September 2026.) [QC Policy Memo 26-06 and FY 2027 revisions to Handbook 310](https://www.usda.gov/sites/default/files/guidance-documents/fna.snapQCpm26-06handbook310.pdf), revision summary and Handbook chapters 2, 4, 6–7 and 13. See the [official issuance page](https://www.fna.usda.gov/snap/qc/handbook310) and the [earlier through-26-04 copy](https://snapqcs.fns.usda.gov/Welcome/Doc/FNS310Handbook.pdf). Compare versions rather than assuming the welcome-page PDF is latest.

<a id="r03"></a>
**[3] U.S. Department of Agriculture.** (n.d.) [SNAP-QCS State System Welcome Page](https://snapqcs.fns.usda.gov/Default.aspx) and [production access instructions](https://snapqcs.fns.usda.gov/Welcome/Doc/SnapQcsProductionEauthInstructions.pdf). Operational system documentation; not a signed-in account test.

<a id="r04"></a>
**[4] U.S. Department of Agriculture.** (2026.) [SNAP Payment Error Rates](https://www.fna.usda.gov/snap/qc/per), [SNAP Case and Procedural Error Rates](https://www.fna.usda.gov/snap/qc/caper), and [SNAP QC Error Tolerance Threshold](https://www.fna.usda.gov/snap/qc/ett). Official series, distinct measures and fiscal-year thresholds.

<a id="r05"></a>
**[5] U.S. Department of Agriculture.** (2024.) [SNAP: Keys to Payment Accuracy](https://digitalgovernmenthub.org/wp-content/uploads/2026/02/snap-qc-keys-payment-accuracy-guide-062424.pdf), especially pp. 3–8 and the corrective action section; and [Effective Practices, Promising Initiatives, and Helpful Resources](https://www.fna.usda.gov/snap/qc/payment-accuracy-tips), based on state listening sessions. Guidance and agency experience.

<a id="r06"></a>
**[6] U.S. Department of Agriculture.** (2024–2025.) [Keys to Application Processing Timeliness](https://digitalgovernmenthub.org/wp-content/uploads/2024/07/snap-qc-keys-apt-guide-062424.pdf) and [Strategies for Balancing Accuracy and Timeliness](https://digitalgovernmenthub.org/wp-content/uploads/2026/02/snap-qc-supplement-keys2025.pdf). Operational guidance; see [7 CFR § 273.2](https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-273/section-273.2) for application-processing authority.

<a id="r07"></a>
**[7] U.S. Department of Agriculture, Food and Nutrition Service.** (2015.) [Enhancing SNAP Quality Control Completion Rates](https://fns-prod.azureedge.us/sites/default/files/ops/SNAPQCCompletion.pdf), chapter 3, “Secondary Reviews of QC Findings”; and (2019) [Feasibility of Revising the SNAP Quality Control Review Process](https://fns-prod.azureedge.us/sites/default/files/resource-files/SNAPQC_Feasibility.pdf), chapters 1–3. The latter evaluates alternatives to the two-tier process; it does not establish that they were adopted.

<a id="r08"></a>
**[8] United States Congress and Congressional Research Service.** (2025–2026.) [Public Law 119-21, §§ 10105–10106, 139 Stat. 83–85](https://www.govinfo.gov/link/plaw/119/public/21); [CRS Insight IN12723](https://www.congress.gov/crs-report/IN12723); [S. 5526 status](https://www.congress.gov/bill/119th-congress/senate-bill/5526/all-info). Enacted text and separate legislative proposal.

<a id="r09"></a>
**[9] Kansas Department for Children and Families.** (2024–2026.) [FY 2025 SNAP Active and Negative Action Sampling Plan](https://www.dcf.ks.gov/services/ees/Documents/Reports/Food%20Assistance%20FY%202025%20State%20Plan/FY25%20KS%204%20QC%20Sample%20Plan.pdf), sections II–V; [January 2026 legislative testimony](https://www.dcf.ks.gov/Agency/Testimony/Documents/2026%20Testimony/1.15%20HWR%20DCF%20SNAP%20Waiver%20%26%20PER%20-%20A.pdf). State sampling plan and state testimony.

<a id="r10"></a>
**[10] California Department of Social Services.** (30 December 2025.) [All County Letter 25-91: Trial Transition of CalFresh Federal Quality Control Active Case Reviews to CDSS](https://www.cdss.ca.gov/Portals/9/Additional-Resources/Letters-and-Notices/ACLs/2025/25-91.pdf), pp. 1–3. Time-limited operating instruction.

<a id="r11"></a>
**[11] Delaware Department of Health and Social Services.** (2025.) [HSS-25-050: SNAP Quality Control Data Automation, addendum 1](https://bidcondocs.delaware.gov/HSS/HSS25050-SNAPQTYCTL-ad1.pdf), §§ 2.2–2.3; [final vendor questions and answers, addendum 4](https://bidcondocs.delaware.gov/HSS/HSS25050-SNAPQTYCTL-ad4..pdf), sections on current workflow, roles and dashboards. Market research, not implementation evidence.

<a id="r12"></a>
**[12] Arkansas Department of Human Services.** (26 August 2026.) [SNAP Quality Control Overview & Payment Error Rate Improvement Strategies](https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FAssembly%2FMeeting%20Attachments%2F430%2F27965%2FExhibit%20D%20%20SNAP%20PER%20Overview%20Improvement%20Strategy.pdf), Exhibit D, slides on sampling, second-party reviews, and automation. State-reported operations and plans.

<a id="r13"></a>
**[13] California Legislature.** (17 September 2025.) [SB 146, chaptered text](https://leginfo.legislature.ca.gov/faces/billNavClient.xhtml?bill_id=202520260SB146), CalFresh provisions on accuracy, administration and reporting. Enacted state law.

<a id="r14"></a>
**[14] U.S. Digital Response.** (2026.) [SNAP Payment Accuracy Playbook](https://usdr.gitbook.io/benefits-resource-hub), especially sections 1–3 and the state data resource; [publisher's complete page index](https://usdr.gitbook.io/benefits-resource-hub/llms.txt). Eight-state implementation research; not an impact evaluation.

<a id="r15"></a>
**[15] Feliz, I., Mihovich, C., Welch, R., Thorn, B., & Weber, E.** (2026.) [Root Cause Analysis Report: California SNAP Payment Accuracy Support](https://www.cdss.ca.gov/Portals/9/CalFreshResourceCenter/CalFresh%20PER%20Root%20Cause%20Analysis%20Report%20-%20Final.pdf). Westat for CDSS, pp. 1–8. Administrative data and mixed-methods state diagnosis.

<a id="r16"></a>
**[16] Thorn, B., Baier, K., Beckerman-Hsu, J., Giesen, L., Calvin, K., McCall, J., Esposito, J., Campbell, N., & Chance, S.** (2025.) [Understanding Risk Assessment in Supplemental Nutrition Assistance Program Payment Accuracy: Final Report](https://digitalgovernmenthub.org/wp-content/uploads/2026/01/snap-SRAFinalReport.pdf). USDA, executive summary pp. 1–6 and evaluation appendices; [agency research entry](https://www.fns.usda.gov/research/snap/risk-assessment).

<a id="r17"></a>
**[17] Better Government Lab.** (30 January 2026.) [Reducing SNAP Error Rates: Initial Observations from Modeling Public QC Data](https://digitalgovernmenthub.org/wp-content/uploads/2026/05/Reducing-SNAP-Error-Rates_-Initial-Observations-from-Modeling-Public-QC-Data.pdf), pp. 1–2 and figs. 1–5. Exploratory analysis; comparison features are not eligibility criteria.

<a id="r18"></a>
**[18] Better Government Lab, SCALE Lab, & Aspen Financial Security Program.** (2 March 2026.) [QC Data Workshop: Predictive Analytics for SNAP PER Reduction](https://digitalgovernmenthub.org/wp-content/uploads/2026/04/SNAP-QC-Data-Workshop-Summary-3-2-26.pdf), pp. 1–7. Workshop summary, not a federal rule or model evaluation.

<a id="r19"></a>
**[19] Commonwealth of Virginia.** (2025.) [Executive Directive Thirteen: Materially Reducing Errors in SNAP Benefit Processing](https://digitalgovernmenthub.org/wp-content/uploads/2025/11/ED-13-Materially-Reducing-Errors-in-Supplemental-Nutrition-Assistance-Program-Benefit-Processing.pdf); [Department of Social Services October legislative briefing](https://sfac.virginia.gov/pdf/committee_meeting_presentations/2025/Interim/10142025_No4_DSS.pdf). Executive direction and agency implementation account.

<a id="r20"></a>
**[20] U.S. Department of Agriculture, Food and Nutrition Service.** (February 2025.) [Revised Use of Advanced Automation in SNAP](https://digitalgovernmenthub.org/wp-content/uploads/2025/07/snap-automation-revised-022425.pdf), pp. 1–4. Federal memo hosted by the Hub; state examples, distinctions among major changes and approval pathways.

<a id="r21"></a>
**[21] Safety Net Response.** (20 April 2026.) [Promising Practices in SNAP PER Reduction: A State Case Study](https://safetynetresponse.org/blog/promising-practices-in-snap-per-reduction-a-state-case-study/). Anonymized description of preauthorization work; projected impacts are not observed changes.

<a id="r22"></a>
**[22] Center on Budget and Policy Priorities.** (2024.) [How to Streamline Verification of Eligibility for Medicaid and SNAP](https://digitalgovernmenthub.org/wp-content/uploads/2024/07/CBPP_SNAPMedicaidStreamlining.pdf), SNAP verification sections. Practice analysis; apply the relevant program regulation and state option rather than treating the report as authority.

<a id="r23"></a>
**[23] Code for America.** (2025.) [Reducing Payment Error Rates for SNAP](https://codeforamerica.org/news/reducing-payment-error-rates-for-snap/). Practitioner recommendations for worker tooling, accessible notices and separately measurable interventions.

<a id="r24"></a>
**[24] Better Government Lab.** (2025–2026.) [SNAP Quality Control Resources for States](https://www.bettergovernmentlab.org/resources/snap-quality-control-error-viewer), [public Error Viewer](https://bettergovernmentlab.shinyapps.io/snap-qc-shiny/), and [state workbook release v2.8.1](https://github.com/giannella/snap_qc/releases/tag/v2.8.1), dated 12 November 2026. Public-data tooling, not a case-processing system.

<a id="r25"></a>
**[25] Whisman, B. / American Public Human Services Association.** (2026.) [State Strategies to Improve SNAP Payment Accuracy: Early Lessons from the First Year of H.R. 1 Implementation](https://aphsa.org/wp-content/uploads/2026/06/2026-06_APHSA-State-SNAP-Survey-Results.pdf), pp. 1–5, and [State Approaches to SNAP PER Reduction and H.R. 1 Implementation Overview](https://aphsa.org/wp-content/uploads/2026/04/2026_APHSA-State-Approaches-to-PER-Reduction-and-HR1-Implementation.pdf). Survey and qualitative implementation accounts.

<a id="r26"></a>
**[26] Kennan, A., & Goodman, J.** (2025; updated March 2026.) [Implementing Benefits Eligibility + Enrollment Systems: State Responses to H.R. 1](https://digitalgovernmenthub.org/publications/implementing-benefits-eligibility-enrollment-systems-state-responses-to-h-r-1/). Digital Benefits Network, Beeck Center. Interview evidence, not a substitute for current legal status.

<a id="r27"></a>
**[27] U.S. Department of Agriculture, Food and Nutrition Service.** (July 2024.) [SNAP Corrective Action Plan: Quality Control Review Reports, State Requirements](https://www.usda.gov/sites/default/files/guidance-documents/FNS.snap-capstaterequirements-july24.pdf), sections 2–5. Guidance on plan requirements, validation and closure; read with the regulations and current agency instructions.

<a id="r28"></a>
**[28] Digital Government Hub.** (Index snapshot, 20 November 2026.) [SNAP program collection](https://digitalgovernmenthub.org/benefits-program/snap-supplemental-nutrition-assistance-program/), [H.R. 1 library filter](https://digitalgovernmenthub.org/library/?topic%5B0%5D=h-r-1-implementation), [Payments collection](https://digitalgovernmenthub.org/benefits-journey/payments/), and the site’s searches for [SNAP](https://digitalgovernmenthub.org/?s=SNAP), [quality control](https://digitalgovernmenthub.org/?s=quality+control), [payment accuracy](https://digitalgovernmenthub.org/?s=payment+accuracy), and [payment error rate](https://digitalgovernmenthub.org/?s=payment+error+rate). Discovery layer, not authority for legal or operating claims.

<a id="r29"></a>
**[29] Centers for Medicare & Medicaid Services.** (February 2025.) [State Medicaid Error Rate Findings System Overview, Review Year 2026](https://www.cms.gov/files/document/ry-2026-smerf-overview.pdf#page=70), especially slide 70. Public screenshots from a different program; used only as a design analogue.
