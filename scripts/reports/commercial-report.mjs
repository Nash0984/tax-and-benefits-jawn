import { capabilitySections } from './commercial-capabilities.mjs';
import { strategySections } from './commercial-strategy.mjs';

export const commercialReport = {
  title: 'Commercial viability and competitive readiness',
  subtitle: 'A holistic assessment of the white-label, rules-as-code public-benefits and tax platform',
  date: '2026-11-25',
  verdict: 'Recognizable functional workflows: yes. Full competitive parity and production commercial readiness: not yet demonstrated.',
  summary: 'This is more than a dashboard or a mockup: it contains working applicant, partner, caseworker, policy and owner workflows, real Z3 execution and governed LLM integration. The current evidence supports a substantive product foundation and a conditional route to buyer evaluation. It does not support claiming that all nationwide benefits, tax filing, official submissions and incumbent enterprise functions are complete, validated or operational.',
  positioning: 'For public-benefits agencies and service networks that need defensible evidence review and controlled policy execution, this platform can provide a white-label case-and-evidence experience with program-specific rules, solver artifacts, optional governed language-model assistance and accountable human decisions. Its commercial advantage must be demonstrated in completion, accuracy, staff effort and audit reconstruction—not inferred from architecture.',
  recommendations: [
    'Preserve the national platform scope, but contract for explicitly validated jobs and program/jurisdiction coverage rather than promising universal parity.',
    'Close production data, real-data processing, identity and external-transaction acceptance dependencies before a real-data release.',
    'Prove the evidence-to-human-decision chain against buyer-adjudicated cases and incumbent/manual workflows; measure outcomes, cost and usability.',
  ],
  methodology: 'Assessment combines current application source inspection and validation completed November 25 with public vendor pages fetched November 14 and attributed historical portfolio research. This refresh did not repeat vendor research, customer interviews, competitor trials, legal review, penetration testing, or a portfolio-wide re-inventory. Missing evidence is labeled unverified, not automatically absent.',
  sections: [...capabilitySections.slice(0, 1), strategySections[0], capabilitySections[1], capabilitySections[2], ...strategySections.slice(1)],
  sources: [
    ['1', 'Cúram integrated eligibility, Catalyst and Action View', 'https://www.merative.com/curam/integrated-eligibility-enrollment', 'Fetched November 14; current page describes AI-assisted configuration, traceability, assurance and benefit/financial operations. Vendor claims, not independent validation.'],
    ['2', 'Deloitte HHS NextGen', 'https://www.deloitte.com/us/en/Industries/government-public/about/hhs-nextgen-platform.html', 'Fetched November 14; modular intake, eligibility, case management, financial management and reporting. Deployment claims are vendor-reported.'],
    ['3', 'Truv public-sector verification', 'https://truv.com/public-sector', 'Fetched November 14; payroll/bank/document, volunteer/community and self-service verification. Coverage, security and performance claims were not independently audited.'],
    ['4', 'Truework verification platform', 'https://www.truework.com/', 'Fetched November 14; multi-method verification orchestration. No numerical coverage or performance claim is adopted as a benchmark here.'],
    ['5', 'Code for America social safety net', 'https://codeforamerica.org/programs/social-safety-net/', 'Fetched November 14; enrollment, renewals, communications, human-centered design and responsible AI. Outcome claims are attributed to the organization.'],
    ['6', 'Code for America tax benefits', 'https://codeforamerica.org/programs/tax-benefits/', 'Fetched November 14; assisted filing and simplified filing examples. Availability is product/state/time-specific.'],
    ['7', 'PolicyEngine US', 'https://policyengine.org/us', 'Fetched November 14; open-source tax-benefit analysis, policy simulation and household tools. Calculation is not official filing.'],
    ['8', 'TaxSlayer Pro', 'https://www.taxslayerpro.com/', 'Fetched November 14; return preparation, transmission, signatures and client portals. No paid product trial was conducted.'],
    ['9', 'Earlier competitive and portfolio research', 'scripts/competitive-analysis-data.mjs', 'November 11 historical snapshot retained with repository-specific findings, prior alternatives and source URLs. Not current integration status or a fresh sibling audit.'],
    ['10', 'Current implementation and regression evidence', 'local-source-and-test-evidence', 'Source paths are listed by section. November 25 follow-up: 576 tests across 19 suites passed; the build passed; and repository standards checked 1,072 tracked files with zero failures. Four November 24 browser journeys used test-server-created sessions, not live Clerk sign-in. These results exclude live provider, employer, city-record, and government-authority transactions.'],
  ],
};
