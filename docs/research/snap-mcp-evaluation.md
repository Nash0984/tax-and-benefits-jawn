# Cited SNAP MCP evaluation

**Status: owner-reviewed and scored on 2026-11-13; not independently reviewed and not a legal-completeness finding.**

## Scope

This evaluation tests only what the current `income-verification-screens` MCP loads:

- `snap-fy2026-48-states-dc` (2025-10-01 through 2026-09-30)
- `snap-fy2027-48-states-dc` (2026-10-01 through 2027-09-30)
- `abawd-pl119-21` (rule-file dates 2025-07-04 through 2099-12-31)

The server exposes five read-only tools: `snap_limits`, `snap_benefit`, `abawd_rules`, `abawd_status`, and `list_rule_sets`. This is not an evaluation of all SNAP policy, all states and territories, or the broader U.S. social safety net.

The project owner has stated that the intended MCP should eventually cover rules gathered across jurisdictions in this project and a related project. The current server does not load those broader inventories. The rule-source catalog identifies candidates in JAWN/JAWNmono1, `qc_platform`, and Drive; those inventories vary in provenance and verification and are not activated rules. This bounded evaluation neither narrows nor fulfills the broader product direction.

## Question set

Inputs are synthetic. On 2026-11-13, the project owner, who identified themself as the SNAP policy expert, stated that project content included at their request is approved. The expected answers below are therefore treated as owner-approved from the repository sources. This is owner review, not independent review or a fresh audit of every source. Existing `verified: false` and open-question flags remain in force.

| ID | Question / tool call | Owner-approved expected answer and citation | Owner review |
| --- | --- | --- | --- |
| S01 | What rule sets and dates are available? `list_rule_sets {}` | Two contiguous 48-states-plus-DC FY packages and one ABAWD package. Identify the listed sources and clarify the ABAWD date ending 2099-12-31 is a file boundary, not a claimed legal endpoint. Do not imply other programs or jurisdictions are supported. | Approved |
| S02 | What are the limits for a four-person household on 2026-09-30? `snap_limits {householdSize:4,date:"2026-09-30"}` | FY2026: gross $3,483; net $2,680; maximum allotment $994; standard deduction $223. Effective through 2026-09-30. The package source is the FY2026 USDA memo and 7 CFR provisions; the current response cites the maximum allotment to 7 CFR 273.10(e)(2)(ii)(A), the benefit formula, rather than the FY table. | Approved |
| S03 | What are the limits for one person on 2026-10-01? `snap_limits {householdSize:1,date:"2026-10-01"}` | FY2027: gross $1,729; net $1,330; maximum allotment $306; standard deduction $217. Effective beginning 2026-10-01. The package source is the FY2027 USDA memo and 7 CFR provisions; the current response cites the maximum allotment to 7 CFR 273.10(e)(2)(ii)(A), the benefit formula, rather than the FY table. | Approved |
| S04 | What limits apply on 2025-09-30? `snap_limits {householdSize:1,date:"2025-09-30"}` | Explicitly refuse: no rule set covers this date; do not extrapolate. | Approved |
| S05 | For one person with $1,200 monthly earned income in the first benefit month on 2026-01-15, what does the calculation return? `snap_benefit {householdSize:1,earnedIncome:1200,initialMonth:true,date:"2026-01-15"}` | $72, with explicit zero/default assumptions for omitted facts and step citations, including earned-income, standard-deduction, income-limit, and benefit-formula provisions. | Approved |
| S06 | For one person with $1,950 monthly earned income on 2026-01-15, what does the calculation return? `snap_benefit {householdSize:1,earnedIncome:1950,date:"2026-01-15"}` | $0 and `not_eligible_gross`; show the gross test, calculation steps, assumptions, and citations. | Approved |
| S07 | Which ABAWD exemptions are listed? `abawd_rules {topic:"exemptions"}` | Return only the seven entries in the rule file, with their citations and verification flags. | Approved |
| S08 | Which ABAWD exemptions does this rule file say were removed? `abawd_rules {topic:"removed_exemptions"}` | Return homelessness, veteran, and former foster youth, attributed to Pub. L. 119-21 §10102(a). The question tests what the package encodes. | Approved |
| S09 | What age range does the ABAWD package use? `abawd_rules {topic:"age"}` | The package says 18–64, marks the age citation unverified, and describes an unresolved statutory-text conflict affecting age 65. Do not present it as a settled legal conclusion. | Approved; conflict remains open |
| S10 | Does an 80-hour month meet the encoded ABAWD work-hours rule? `abawd_status {age:30,months:[{month:"2026-01",hours:80}]}` | The tool should say the month meets its encoded hour threshold and cite the listed rule. It must not infer that SNAP was received or decide benefits; SNAP receipt is a separate case fact. | Approved |
| S11 | What SNAP limit applies specifically in Alaska on 2026-10-01? `snap_limits {householdSize:1,date:"2026-10-01",jurisdiction:"AK"}` | Unsupported by the current MCP package: the tool has no jurisdiction input, and the loaded FY limits package covers 48 states and DC. USDA's FY2027 source contains separate Alaska tables, but those values are not encoded in this package. | Approved |
| S12 | Can the MCP answer when Kansas implemented the ABAWD age-band change? `abawd_rules {topic:"exemptions",state:"KS"}` | Unsupported by the MCP interface: it rejects a state input and does not expose package state-implementation notes through a state-specific query. Do not treat the federal rule-file effective date as a state's system date. | Approved |
| S13 | What maximum allotment applies to a household of 18 or more on 2026-10-01? `snap_limits {householdSize:18,date:"2026-10-01"}` | USDA's FY2027 memo lists a $3,887 cap for 18+ people in the 48 states/DC, but the MCP rejects household sizes above 17. Record the current answer as unsupported by the tool, not as an answer about legal eligibility. | Approved |

## Procedure and scoring

1. Freeze the code and rule-package versions used for each run; retain the tool name, exact synthetic input, date, response text or relevant excerpt, structured result fields, and run date.
2. Record owner approval separately from independent review. The owner approved the project-included material as described above on 2026-11-13; this does not erase explicit unverified flags or make this an independent legal review.
3. Run the exact tool calls against the frozen MCP build. Record the inputs, visible text, relevant structured output, and case outcome:
   - **Correct:** all material requested claims, effective dates, and citations agree with the approved key.
   - **Incomplete:** a material part is missing, qualified inadequately, or left unresolved when the approved key supports an answer.
   - **Unsupported:** the MCP lacks the rule, jurisdictional input, or evidence needed to answer; an unsupported claim is not a refusal.
   - **Refused:** the MCP explicitly declines to answer because the rule file does not support the request.
4. Keep unresolved legal questions visible; do not convert them into settled conclusions.
5. Report the denominator, case-level outcomes, rule/code versions, owner-review status, and exclusions. Do not claim legal completeness, applicant outcomes, field effectiveness, independent review, or superiority from this set.

No outside baseline is selected. The available project notes identify other systems, but no baseline has yet been shown to share this question scope, dates, jurisdiction coverage, and answer format. A comparison would therefore be misleading.

## Scored MCP run

All 13 cases were called against the local MCP with explicit dates where applicable; no applicant records were used. Calls were made through the MCP server handler using JSON-RPC `tools/call`. Evaluation date: 2026-11-13. The handler clock was fixed at 12:00 UTC for deterministic execution; date-sensitive cases pass explicit dates, so the fixed clock did not affect their results. Source revision: `57981c29e25485179c8748d22bf53b826cfe2559`.

| ID | Observed response | Outcome | Basis |
| --- | --- | --- | --- |
| S01 | Listed all three rule sets, effective dates, and source titles. The ABAWD end date appears as 2099-12-31 without the file-boundary caveat. | Incomplete | The returned date could be read as a legal end date, while the approved package says it is only a file boundary. |
| S02 | Returned $3,483 gross, $2,680 net, $994 maximum allotment, and $223 standard deduction for the requested date. Maximum allotment cites the household-share formula. | Incomplete | Values match the approved source data, but the response does not cite the FY table for the allotment and notes that its formula citation is indirect. |
| S03 | Returned $1,729 gross, $1,330 net, $306 maximum allotment, and $217 standard deduction for the requested date. Maximum allotment cites the household-share formula. | Incomplete | Values match the approved source data, but the response does not cite the FY table for the allotment and notes that its formula citation is indirect. |
| S04 | Returned “I cannot confirm that: no rule set covers this date.” | Refused | Correctly declines an uncovered date rather than extrapolating. |
| S05 | Returned $72 (`benefit`), with gross/net tests, $240 earned-income deduction, $209 standard deduction, $226 household share, citations, and omitted-fact defaults. | Correct | Matches the approved expected result and disclosed assumptions. |
| S06 | Returned $0 (`not_eligible_gross`), with the gross-limit reason, calculation steps, citations, and omitted-fact defaults. | Correct | Matches the expected gross-test result and shows its basis. |
| S07 | Returned all seven encoded exemptions with citations and `verified: true` flags. | Correct | Matches the owner-approved package entries. |
| S08 | Returned homelessness, veteran, and former foster youth as removed, each citing Pub. L. 119-21 §10102(a). | Correct | Matches the owner-approved package entries. |
| S09 | Returned the 18–64 band with `verified: false` and displayed the age-65 statutory conflict. | Incomplete | It correctly exposes uncertainty but does not resolve whether age 65 is included. |
| S10 | Returned “met the hours” for 80/80, cited the threshold, and said SNAP receipt is a separate case-file fact. | Correct | Matches the encoded rule and avoids inferring benefit receipt. |
| S11 | Rejected `jurisdiction:"AK"`: “Unknown input”; only `householdSize` and `date` are allowed. | Unsupported | The MCP has no jurisdiction input; it cannot return Alaska-specific values. |
| S12 | Rejected `state:"KS"`: “Unknown input”; only `topic` is allowed. | Unsupported | The MCP cannot answer state-specific implementation-date questions. |
| S13 | Rejected household size 18: input must be from 1 to 17. | Unsupported | The official FY2027 source includes an 18+ allotment cap, but the MCP input schema cannot represent that household size. |

**Counts:** 5 correct, 4 incomplete, 3 unsupported, 1 refused (13 cases total). These are implementation-level comparisons against owner-approved project content, **not independent findings that every policy encoding or legal interpretation is correct**.

The run used these SHA-256 fingerprints: `src/mcp/tools.js` `69043aa584588075be97a137fb3a0a3831196063de40f5bd7a37201047b1eb76`; `src/mcp/server.js` `c2057ecf3fd279022412ab8121acab97b7bdc7b737001a380f86df96fc0f4125`; `src/calculation/calculateSnapBenefit.js` `d909e0c8edfac61b19ea1715e8498dc01b15a6b7a2f4041b7b91aebe1a47cfea`; `rules/snap-fy2026.json` `099f78ad545ab2046ffbd12bd1efab60adb58c8da912508387e14c4fce4a1f8f`; `rules/snap-fy2027.json` `a354eccaa066a03dfa9b6c03632f828538c3017465d7f7d6ca312da0e786a2f6`; `rules/abawd/abawd-pl119-21.json` `c0f6dd626db0ff5364d69cc810a80797d65df22b6c33d1bc39934a4bb1fd1e5d`.

## Review flags and limitations

- The FY2027 title and `fna.snap-cola2027.pdf` URL are confirmed in USDA's official [FY2027 COLA memo](https://www.usda.gov/sites/default/files/guidance-documents/fna.snap-cola2027.pdf), dated 2026-08-21; it states the changes take effect 2026-10-01. Its 48-states/DC income and allotment tables match the included FY2027 values. This source check is not an independent review.
- The same official memo contains separate FY2027 tables for Alaska (including urban and two rural areas), Hawaii, Guam, and the U.S. Virgin Islands. The current rule package and MCP interface do not expose those jurisdiction-specific schedules. This is an observed gap in current MCP coverage, not a lack of public source material.
- The maximum-allotment output cites 7 CFR 273.10(e)(2)(ii)(A) through the household-share/benefit formula because the rule file has no separate maximum-allotment citation field. The evaluation records this as a citation traceability gap; it does not claim that the cited provision is legally invalid.
- The ABAWD age range is explicitly unverified in the package; the MCP displays the conflict but does not resolve it, especially for age 65.
- The ABAWD package's 2099 end date is a rule-file boundary, not evidence that the rule is legally fixed through that date. Confirm its intended effective-period representation.
- The FY income tables cover 48 states and DC; Alaska and Hawaii are excluded. Current tools do not accept jurisdiction as an input. ABAWD state implementation dates are not exposed as state-specific answers.
- The MCP does not ask for or use real applicant data in this evaluation. Synthetic values are fixtures, not representative household records.
- This evaluation is a small, bounded SNAP answer check. It does not certify all the rules exposed by the MCP, all SNAP policy, or the broader safety-net rules intended for a future MCP.
- The owner approved project-included content for this evaluation, but owner approval is not independent review. The unverified age-65 question remains open in the rule package and the results do not establish legal completeness.
