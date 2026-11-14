// Evidence-backed product jobs, not a count of screens or catalog entries.
export const capabilitySections = [
  {
    id: 'jobs', title: 'Recognizable real-world jobs and completion boundaries',
    introduction: 'Users of eligibility, verification and agency administration software will recognize these workflows. A tested internal workflow is not the same as completing a transaction with an outside authority.',
    rows: [
      ['Applicant income verification', 'Implemented; browser-tested with synthetic documents', 'Access code, provider-specific consent, upload, extraction candidate, confirmation and staff review. Employer records are synthetic; payroll/bank network coverage is not established.'],
      ['Community-partner evidence', 'Implemented; browser-tested', 'Partner registration, signing, consent, pending evidence and human approval. A signature establishes the signing key, not the truth of the underlying claim.'],
      ['SNAP calculation and exemptions', 'Implemented for supported rules', 'Cited/effective-dated calculations and partner/exemption checks. This is not evidence that every SNAP exception in every jurisdiction is executable.'],
      ['Other program casework, including Medicaid', 'Implemented; package-dependent', 'Separate case facts, applicant attestation, partner evidence, Z3 checks, human decision and simulated submission. The engine explicitly records completeEligibilityDetermination=false for these named-rule checks.'],
      ['Program discovery and source review', 'Implemented; coverage varies', 'Program directory, source/provenance registries and package mapping. Cataloged, sourced, executable, reviewed and officially connected are different coverage states.'],
      ['Policy administration', 'Implemented; browser-tested', 'Stage policy, run typed boundary scenarios, inspect solver proof, approve activation and explicitly rebind a case. Review and legal completeness remain human responsibilities.'],
      ['Agency and platform administration', 'Implemented; browser-tested', 'Agency-bound staff, independent platform owner, explicit agency entry, permissions, invitations and history. Actual production Clerk sign-in was not exercised.'],
      ['Communications and support', 'Implemented components; operational readiness varies', 'Support interactions, provider settings, approval controls and delivery implementations exist. Connected development tools do not establish live tenant delivery or staffed service operations.'],
      ['Official benefits submission', 'Internal lifecycle implemented; external completion unverified', 'The program submission component is a simulator. A simulated receipt is not agency acceptance, enrollment or payment. Live adapters need authority-specific access and end-to-end acknowledgements.'],
      ['Tax-return preparation and filing', 'Not established as end-to-end functionality here', 'Program/tax-relief rules and related portfolio work do not establish a complete return engine, tax-year forms, signatures, transmission, rejection correction, amendments or IRS/state acceptance.'],
      ['Renewals, appeals and financial operations', 'Full lifecycle parity not established', 'Do not infer complete ex parte renewal, hearings, adverse-action notice delivery, issuance, recoupment or reconciliation from case status, a human decision or a contact log.'],
    ],
    evidence: ['src/programs/programCaseEvaluation.js', 'src/programs/syntheticSubmissionSimulator.js', 'src/programs/programCaseService.js', 'src/programs/programPartnerEvidence.js', 'src/programs/programDirectory.js', 'src/calculation/snapRules.js', 'tests/roleWorkflows.test.js'],
  },
  {
    id: 'intelligence', title: 'Neurosymbolic AI, machine learning and predictive analytics',
    paragraphs: [
      'The current application contains real neurosymbolic implementation, not merely an AI label: program-case evaluation calls Z3, requires a satisfiable model plus an unsatisfiable alternative-result check and proof, records rule/fact/provider snapshots, and can request a constrained natural-language explanation. Final decisions remain with authorized staff.',
      'Agency-controlled adapters exist for OpenAI, Anthropic, Gemini, OpenRouter and xAI. Routed income extraction and rules assistance are implemented. Model capabilities declared in a registry do not prove every task has a complete caller or that any provider has been validated on real casework.',
      'The deterministic guarantee belongs to the encoded symbolic calculation, not to an LLM response. Natural-language explanations can be wrong and must remain tied to validated rule checks. Z3 proves consequences of the encoding; it does not prove that a legal interpretation, input fact, citation or complete jurisdictional policy is correct.',
      'The income service treats document content as untrusted, constrains output, supports abort/timeout behavior and requires consent. Its inspected disclosure path rejects non-synthetic document transmission. That protects development; it is also a material readiness dependency for real-data document processing.',
      'No validated production predictive-analytics capability was established in this assessment. Prior sibling research identified workload forecasting, outcome monitoring and model-promotion gates. Those are attributed reuse candidates, not current deployed features of this repository.',
    ],
    rows: [
      ['Built now', 'Audited model-assisted rules and extraction', 'Evaluate evidence with explicit policy versions, typed inputs, retained model actions and human authority.'],
      ['Next evaluation priority', 'Document extraction quality and explanation fidelity', 'Measure field-level errors, unsupported claims, abstention, correction effort and subgroup/document-type performance; compare models and a non-LLM baseline.'],
      ['Potential extension', 'Aggregate workload forecasting', 'Back-test against a naive baseline, retain uncertainty and avoid applicant ranking. Do not reuse another product’s accuracy claims.'],
      ['Potential extension', 'Policy-change impact testing', 'Extend existing scenario controls with adjudicated regression sets and historical replay under explicit authority; do not silently rewrite prior decisions.'],
    ],
    evidence: ['src/rules/z3Engine.js', 'src/programs/programCaseEvaluation.js', 'src/ai/providerAdapters.js', 'src/ai/incomeExtraction.js', 'src/ai/validateRulesAssistance.js', 'tests/incomeExtraction.test.js', 'tests/policyControl.test.js'],
  },
  {
    id: 'usability', title: 'Human-centered usability is partly verified, not assumed',
    paragraphs: [
      'Eight interactive Chromium checks passed in the preceding shipping review: program cases, income evidence, partner evaluations, platform owner, agency/role entry, staff management, provider settings and program policy. Checks include 390/768/1280px layouts, with additional widths in some scripts, labels, focus and error/retry states. The running neutral entry screen was also inspected.',
      'These are meaningful engineering checks, but synthetic staff identities and predictable tasks do not establish that unfamiliar applicants, community partners, caseworkers or administrators can independently complete their jobs. Real Clerk sign-in, live provider transactions, official submissions, assistive-technology conformance and field performance remain unverified.',
      'Recommended acceptance exercise, not a claim of completed research: representative users independently complete access, consent, upload/correction, evidence review, explanation, human decision and status recovery. Observe completion without coaching, misinterpretations, time, repeat entry, accessibility barriers and the ability to distinguish pending, verified and officially accepted states.',
      'Combined federal/state/local navigation remains the product direction. The owner requires separate program data, evidence, rules and decisions; a unified experience must not silently copy household data across those boundaries. This differs from some competitors’ cross-program evidence-reuse models and must be explained in demonstrations and integration design.',
    ],
    evidence: ['scripts/check-program-cases-browser.js', 'scripts/check-income-evidence-browser.js', 'scripts/check-partner-evaluations-browser.js', 'scripts/check-platform-owner-browser.js', 'scripts/check-safe-entry-role-browser.js', 'scripts/check-staff-management-browser.js', 'scripts/check-ai-provider-settings-browser.js', 'scripts/check-program-policy-browser.js'],
  },
];
