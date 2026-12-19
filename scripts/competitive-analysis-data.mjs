// Historical research snapshot. Current assessment: reports/commercial-report.mjs.
// Implementation and transfer-status claims below must not be reused as current facts.
export const report = {
  title: "Historical research: public benefits verification",
  subtitle: "Competitive landscape and human-centered product direction",
  date: "November 11, 2026",
  pageCount: 19,
  audience: "State and agency teams working across eligibility, verification, and applicant support",
  summary:
    "The imported verification app is a focused synthetic workspace, while separate live JAWN and QC repositories contain broader eligibility and quality-control code. Do not treat those codebases as one integrated deployment. The product opportunity is one federal/state/City program-finding experience with separate, traceable program decisions and official handoffs.",
  recommendations: [
    "Prototype a traceable Proof-to-decision receipt spanning request, consent, evidence, human review, and next status.",
    "Treat differentiation as unproven: established vendors already advertise verification hubs, data-source integrations, and reduced-price offers.",
    "Bring federal, state, and Philadelphia City options into one applicant journey, while keeping each program's authority, rules, evidence, result, and submission path distinct. Use existing City combined applications until an approved direct integration exists.",
  ],
  appSnapshot: [
    "Present: synthetic SNAP income calculation and review, applicant access codes and document upload, partner records and consent, exemption flows, staff access controls, audit history, agency isolation, and a synthetic support workspace.",
    "Not present in this imported repo: a live state IEE connection, an operational Medicaid workflow, a City program navigator, provider-backed messaging, production authorization, or real-user validation. Related JAWN code is inventoried separately.",
    "The adapter registry is not yet called by the applicant or caseworker flows. The product is a development prototype, not a deployable state service.",
  ],
  alternatives: [
    {
      name: "Merative Cúram",
      category: "Integrated eligibility platform",
      offer: "Configurable HHS eligibility and entitlement, citizen self-service, data integration, and incremental modules.",
      scale: "Established enterprise product; current product-specific headcount not assessed.",
      pricing: "No public price found on the reviewed product page.",
      fit: "Direct alternative when an agency is modernizing or extending its core eligibility platform.",
      evidence: "Vendor describes a domain-specific eligibility engine, self-service, and modular additions.",
      refs: [4],
    },
    {
      name: "Conduent BenePath",
      category: "Eligibility and constituent experience suite",
      offer: "Application processing, enrollment assistance, digital communication, self-service, and contact-center operations across benefit programs.",
      scale: "Conduent reported approximately 51,000 associates at year-end 2025.",
      pricing: "No public price found on the reviewed product page.",
      fit: "Direct alternative when an agency seeks a broad, modular citizen-service and eligibility suite.",
      evidence: "Vendor describes existing-system integration and omnichannel operations; product announcement is from 2022.",
      refs: [5, 10],
    },
    {
      name: "Deloitte HHS NextGen",
      category: "Integrated eligibility platform and services",
      offer: "More than 30 prebuilt HHS modules, including intake, eligibility, case management, self-service, and reporting.",
      scale: "Large global professional-services firm; product-specific team size not assessed.",
      pricing: "No list price found; CMS lists a limited, client-specific reduced-price offer [13].",
      fit: "Direct alternative for state-wide modernization, modular implementation, and system integration.",
      evidence: "CMS described Deloitte's NextGen Verification Hub as multi-source, with first-year no-cost installation for existing E&E clients and discounted subscriptions/integration through 2028; CMS does not endorse or certify vendors.",
      refs: [6, 13],
    },
    {
      name: "Maximus",
      category: "Eligibility operations and technology",
      offer: "Medicaid eligibility and enrollment, outreach, self-service reporting, accuracy review, appeals, and contact-center operations.",
      scale: "FY2025 filing reports about 37,200 employees and 9,300 contingent workers.",
      pricing: "No public price found on the reviewed product page.",
      fit: "Alternative or partner where agencies procure operations, eligibility support, and technology together.",
      evidence: "The company describes Accuracy Assistant as an aid for resolving verification issues before determinations.",
      refs: [7, 11],
    },
    {
      name: "Vimo Medicaid Express",
      category: "Medicaid and CHIP eligibility experience",
      offer: "A Medicaid/CHIP portal suite with application and self-service features, including a community-organization portal.",
      scale: "Product introduced in 2025; independent company headcount was not verified.",
      pricing: "No public price found on the reviewed product announcement.",
      fit: "Direct Medicaid-focused alternative for applicant, community partner, and provider experience.",
      evidence: "Reported outcomes and state counts on the page are vendor claims, not independent evaluations.",
      refs: [8],
    },
  ],
  statusQuo: {
    name: "State incumbent plus manual work",
    offer:
      "The most important alternative is often the current state system, agency workarounds, phone/fax, spreadsheets, and no purchase. Any overlay must reduce work without creating a second source of truth.",
    refs: [1, 2, 9],
  },
  competitionOptions: [
    {
      title: "Agency-controlled overlay",
      label: "Recommended first",
      targets: "Cúram, BenePath, NextGen, Maximus, Vimo, and manual work",
      move: "Keep eligibility decisions and the system of record with the agency. Add a white-label applicant-to-worker evidence handoff and program-bounded adapters.",
      advantage: "Fits the current synthetic workflow and avoids competing feature-for-feature with full suites.",
      tradeoff: "Risks creating a second screen and duplicate data entry. Vendors already advertise adjacent tools.",
      proof: "Show lower rework or repeat contact, then pass one agency-approved vendor sandbox contract test.",
      refs: [4, 5, 6, 7, 13],
    },
    {
      title: "Embedded or partner module",
      label: "Distribution option",
      targets: "Established eligibility vendors and systems integrators",
      move: "Offer Proof Path, Evidence Card, or Adapter Lab as a white-label module inside a vendor or integrator delivery.",
      advantage: "Could use existing procurement, implementation, and support relationships.",
      tradeoff: "Depends on partner APIs and priorities; can limit pricing power, product control, and direct agency access.",
      proof: "Validate partner interest, define a bounded interface, and secure sandbox access before building to an assumed contract.",
      refs: [4, 5, 6],
    },
    {
      title: "Focused workflow specialist",
      label: "Narrow challenger",
      targets: "A repeated verification handoff that crosses applicants, partners, and staff",
      move: "Solve one costly workflow exceptionally well, such as consented partner evidence submission and caseworker resolution.",
      advantage: "Smaller scope makes a measurable pilot more plausible while preserving a state-configurable product.",
      tradeoff: "A narrow product may overlap with portals, contact centers, and accuracy tools already marketed.",
      proof: "Find an agency buyer and benchmark completion, staff handling time, and follow-up contacts against its current process.",
      refs: [5, 7, 8, 9],
    },
    {
      title: "Full-suite challenger",
      label: "Defer",
      targets: "Cúram, BenePath, and Deloitte HHS NextGen",
      move: "Replace or modernize end-to-end eligibility, enrollment, case management, and constituent services.",
      advantage: "Could address broad modernization budgets if backed by a proven delivery organization.",
      tradeoff: "The current prototype lacks live state integration, operational Medicaid, complete service coverage, and production validation.",
      proof: "Do not pursue without state sponsorship, mature delivery capacity, complete program requirements, and a funded procurement path.",
      refs: [4, 5, 6],
    },
  ],
  competitorResponses: [
    {
      target: "Cúram / BenePath / NextGen",
      response: "Integrate with or complement the core platform; compete on a verified cross-role workflow, not a larger feature checklist.",
      refs: [4, 5, 6, 13],
    },
    {
      target: "Maximus",
      response: "Benchmark evidence provenance and human review clarity; do not claim better accuracy without a controlled outcome study.",
      refs: [7],
    },
    {
      target: "Vimo",
      response: "Test whether a connected applicant, partner, and worker evidence trail matters beyond portal access; Vimo already markets applicant and community-organization portals.",
      refs: [8],
    },
    {
      target: "Manual work / no purchase",
      response: "Show less rework and repeat contact without creating a second authoritative record or forcing staff to re-enter data.",
      refs: [1, 2, 9],
    },
  ],
  novelIdeas: [
    {
      name: "Proof-to-decision receipt",
      idea: "Carry one explainable evidence record from request and consent, through applicant/partner submission and human review, to an authoritative next status.",
      competitiveAngle: "The proposed advantage is continuity across roles and systems—not another applicant portal or verification hub.",
      pressure: "Vendors already advertise self-service, multi-source verification, and accuracy support. Public materials do not establish whether they provide this exact end-to-end experience.",
      test: "Run the same synthetic task in the current workflow and prototype; compare completion, duplicate entry, and staff ability to explain the next action.",
      refs: [5, 6, 7, 8, 9, 13],
    },
    {
      name: "Agency-owned adapter conformance kit",
      idea: "Give each agency a program- and version-specific synthetic test pack for allowed fields, consent scope, retries, failures, and audit expectations.",
      competitiveAngle: "A portable, inspectable conformance result could reduce uncertainty when an agency changes vendors or adds a source.",
      pressure: "Competitors advertise modular integration. No reviewed evidence proves a neutral test kit is absent or that agencies would buy it separately.",
      test: "Ask agency integration teams and one approved vendor to run the same contract tests; measure setup time, defects caught, and portability.",
      refs: [2, 3, 4, 6, 12, 13],
    },
    {
      name: "Consent-bounded evidence card",
      idea: "Show only the fields allowed for this agency and program, with source, timestamp, consent state, rule citation, discrepancy, and explicit human action.",
      competitiveAngle: "The combination could make review more explainable while preserving separate SNAP and Medicaid boundaries.",
      pressure: "Audit trails and caseworker tools are common enterprise claims; differentiation depends on usability, configurable permissions, and measured trust—not the label.",
      test: "Use role-based synthetic scenarios; verify staff can trace a result and cannot see data outside the agency/program permission set.",
      refs: [3, 9, 12],
    },
  ],
  noveltyCaveat:
    "These are potentially differentiating combinations, not verified first-to-market inventions. This scan is not an exhaustive product teardown, patent search, or freedom-to-operate opinion. Do not market an idea as unique until customer discovery and deeper competitor/IP review.",
  machineLearning: {
    current: [
      "No trained or hosted ML model, model artifact, training pipeline, prediction endpoint, or predictive analytics dashboard was found in this repository.",
      "The SNAP benefit engine is deterministic, effective-date-aware, and regulation-cited. Its calculation and rule-selection tests verify fixed inputs and expected outputs; this is rules software, not ML.",
      "The MCP server exposes read-only, cited rule and calculation tools to external clients. It does not run an LLM or make predictions itself.",
      "The partner review queue is oldest-first with no risk score. Audit histories and synthetic support-queue counts exist, but they are traceability/basic operational summaries—not predictive analytics.",
    ],
    adjacentResearch:
      "Separate live repositories contain prediction and analytics code; they are not features of this imported app. The appendix distinguishes source-code capability from model validation, deployment, and observed accuracy.",
    opportunities: [
      {
        title: "Cited-rule AI evaluation kit",
        type: "Safest first AI-adjacent build",
        idea: "Use versioned synthetic SNAP questions and expected cited answers to test external AI assistants for correct rules, citations, uncertainty refusals, and regressions.",
        advantage: "Builds on the current deterministic rules engine and MCP tools without sending household data to a model.",
        gate: "Have policy experts approve the synthetic cases and track answer, citation, and refusal accuracy by rule version.",
      },
      {
        title: "Pay-stub reading assistance",
        type: "First applied ML candidate",
        idea: "Use OCR/layout models to suggest employer, pay date, gross pay, pay period, and year-to-date fields; check arithmetic and show a confidence value per field.",
        advantage: "Could reduce manual reading while keeping the existing upload and caseworker-confirmation flow.",
        gate: "Start with generated synthetic documents. A worker confirms every extracted value; low confidence abstains. Never infer fraud or set eligibility.",
      },
      {
        title: "Aggregate workload forecasting",
        type: "Predictive analytics candidate",
        idea: "Forecast queue volume and age by agency, program, and period to help plan staff capacity, with uncertainty ranges.",
        advantage: "Supports operations without predicting which person will comply, qualify, or make a claim.",
        gate: "First establish reliable, minimal timestamp data and a descriptive baseline; require agency-approved retention and suppress small groups.",
      },
    ],
    guardrails: [
      "Keep eligibility, benefit amounts, exemptions, and statutory rule application deterministic, cited, and tested.",
      "Do not use individual fraud, eligibility, noncompliance, or coverage-loss scores to deny, delay, or rank applicants. A later opt-in reminder study would need explicit agency approval and a support-only purpose; the current review queue remains oldest-first.",
      "Keep training and evaluation data synthetic until an agency approves a specific use, data agreement, retention, security, and evaluation plan. Do not pool agency records by default.",
      "For any later model, test error rates and confidence across document types and relevant populations; log model/version, allow abstention and correction, and require human confirmation.",
    ],
  },
  matrix: {
    columns: ["This app", "Cúram", "BenePath", "NextGen", "Maximus", "Vimo"],
    rows: [
      {
        label: "End-to-end eligibility platform",
        values: ["No - narrow demo", "Yes*", "Yes*", "Yes*", "Partial*", "Medicaid*"],
      },
      {
        label: "Applicant self-service",
        values: ["Income/docs", "Yes*", "Yes*", "Yes*", "Yes*", "Yes*"],
      },
      {
        label: "Live state deployments described",
        values: ["No", "Unverified", "Unverified", "30+ states*", "Yes*", "Unverified"],
      },
      {
        label: "SNAP and Medicaid scope",
        values: ["SNAP demo only", "Both*", "Both*", "Both*", "Medicaid*", "Medicaid*"],
      },
      {
        label: "Agency-scoped workflow controls",
        values: ["Yes - synthetic", "Not verified", "Not verified", "Not verified", "Not verified", "Not verified"],
      },
      {
        label: "Pre-decision verification tools",
        values: ["Partial", "Unverified", "Unverified", "Verification Hub*", "Accuracy Assistant*", "Unverified"],
      },
    ],
      note:
       "A star means the vendor publicly describes the capability. 'Not verified' means the reviewed public materials do not establish it; it does not mean the vendor lacks it. SNAP/Medicaid scope is based on [4], [5], [13]; other vendor capabilities are cited on page 2. This is not a product test.",
  },
  positioning: {
    xLabel: "Narrow verification workflow  ->  Full eligibility lifecycle",
    yLabel: "Synthetic / unconnected  ->  State-scale deployment claims",
    points: [
      { label: "This app today", x: 15, y: 9, kind: "current" },
      { label: "Cúram", x: 80, y: 83 },
      { label: "BenePath", x: 83, y: 76 },
      { label: "Deloitte NextGen", x: 88, y: 90 },
      { label: "Maximus", x: 74, y: 81 },
      { label: "Vimo", x: 66, y: 55 },
    ],
    note:
      "The incumbent vendors already advertise modularity, verification tools, or multi-source access [7, 13]. No reviewed evidence proves a unique white space. This map is directional, based on public claims, and does not score quality or performance.",
  },
  kano: [
    {
      title: "Basic expectations",
      text: "Secure access, clear requests, accessible mobile flows, program boundaries, and a truthful receipt/status. Treat these as table stakes, not differentiators [2, 9].",
    },
    {
      title: "Performance drivers",
      text: "Fewer repeat contacts and unusable uploads, faster review, reliable source data, and less duplicate entry. Measure these against the current workflow [7, 9, 13].",
    },
    {
      title: "Potential delighter",
      text: "Portable, program-specific adapter conformance plus an explainable evidence receipt. It is only a differentiator if agencies can verify better outcomes than incumbents.",
    },
  ],
  framework: "Standard-depth Double Diamond",
  hmw:
    "How might we help a household provide exactly the verification it needs, help a worker review it with confidence, and return a traceable result to the agency's existing system - without duplicating eligibility or mixing program rules?",
  insights: [
    {
      title: "State context is the product",
      evidence:
        "USDA notes that each state's SNAP application and process differs. CMS's eligibility toolkit is explicitly for states and their vendor partners.",
      implication:
        "Build explicit state/agency configuration and contract tests, not a universal rules engine that silently assumes one workflow.",
      refs: [1, 2],
    },
    {
      title: "Applicant and worker jobs diverge",
      evidence:
        "CHCS recommends designing applicant upload for clear instructions and worker review for efficient evidence assessment, plus mapping the end-to-end service journey.",
      implication:
        "Pair applicant-side 'what to send / was it received?' with worker-side provenance, discrepancy, decision authority, and next action.",
      refs: [9],
    },
    {
      title: "Program boundaries must be explicit",
      evidence:
        "Federal SNAP rules define a program-specific IEVS use context; CMS guidance covers Medicaid financial verification. The app's Medicaid flow is disabled and its SNAP test adapter is synthetic.",
      implication:
        "Keep permissions, sources, rules, and adapters separate by program. Make source, timestamp, consent, and human action visible; do not add opaque risk scores or automated denials.",
      refs: [3, 12],
    },
  ],
  concepts: [
    {
      name: "Proof Path",
      user: "Applicant or authorized helper",
      idea: "Show the requested proof, why it is needed, acceptable formats, submission receipt, and the next real status. Catch basic file-quality problems before upload.",
      desirable: "High",
      feasible: "High for synthetic MVP; agency contract needed for real statuses",
      viable: "High as a contained workflow",
      risk: "Do applicants understand and trust the request without seeing policy jargon?",
    },
    {
      name: "Evidence Card",
      user: "Caseworker",
      idea: "Show reported value, source value, source and time, consent state, documents, rule citation, discrepancy, human review, and next action in one auditable view.",
      desirable: "High",
      feasible: "High for current demo data",
      viable: "High if it feeds the system of record rather than competing with it",
      risk: "Will agencies accept a second review surface?",
    },
    {
      name: "Adapter Lab",
      user: "Agency IT / integrator",
      idea: "Validate one program-specific vendor contract in a sandbox using allow-listed fields, failure cases, idempotency, and audit expectations before live traffic.",
      desirable: "High for implementation teams",
      feasible: "Medium; vendor sandbox access is required",
      viable: "High as an integration capability, not a state eligibility engine",
      risk: "Will a state vendor provide a usable sandbox and contract?",
    },
  ],
  adoptionForces: [
    ["Push", "Manual, fragmented verification can create repeat contact, rework, and delays [9]."],
    ["Pull", "One visible evidence trail and clear next step could help both applicants and staff."],
    ["Anxiety", "Privacy, accuracy, procurement, duplicate entry, and integration risk are high."],
    ["Habit", "The existing state system, vendor, and established staff procedures already own the workflow."],
  ],
  plan: [
    {
      phase: "1. Validate the handoff",
      timing: "Before new live integrations",
      work: "Map the applicant-to-worker journey with agency staff and community navigators. Prototype Proof Path + Evidence Card using synthetic records and create a versioned cited-rule benchmark for AI answers.",
      gate: "Five moderated task sessions across applicant/helper and staff roles; benchmark uses synthetic questions only; no real household or medical data.",
    },
    {
      phase: "2. Improve the prototype",
      timing: "After workflow validation",
      work: "Implement upload readiness feedback and evidence provenance. Test optional pay-stub OCR in shadow mode with synthetic documents; keep the deterministic calculator authoritative.",
      gate: "At least 4 of 5 participants complete the target task without coaching; a worker confirms every extracted field and no prediction changes eligibility.",
    },
    {
      phase: "3. Prove one adapter",
      timing: "Only with agency approval",
      work: "Choose one state, one program, and one approved vendor sandbox. Test contract, authorization, field minimization, retries, idempotency, failure states, and audit.",
      gate: "Agency-approved contract and security/privacy/accessibility review; no production data until those gates pass.",
    },
  ],
  pilotQuestions: [
    "Can an approved sandbox return source, timestamp, consent scope, and status without changing the agency's eligibility decision?",
    "Can an applicant or helper upload proof from a phone, confirm receipt, and understand the next action?",
    "Can a caseworker trace evidence and explain the next step without re-entering information in a competing system?",
    "What reduction in repeat contact, unusable uploads, or handling time would justify procurement and integration costs?",
  ],
  assumptions: [
    "An agency will buy or approve a focused overlay alongside its current system.",
    "Applicants and workers value the shared evidence handoff enough to change current habits.",
    "A state vendor will permit a bounded sandbox integration and return stable verification outcomes.",
  ],
  conviction:
    "Medium-low. The problem and public-system constraints are well supported; buyer willingness, workflow fit, and overlay procurement are unproven. User interviews and a vendor sandbox could raise or lower confidence.",
  sources: [
    { id: 1, title: "CMS Medicaid Eligibility & Enrollment Toolkit", url: "https://www.medicaid.gov/medicaid/data-systems/medicaid-eligibility-enrollment-toolkit" },
    { id: 2, title: "USDA SNAP Eligibility", url: "https://www.fns.usda.gov/snap/recipient/eligibility" },
    { id: 3, title: "eCFR, 7 CFR 272.8: State income and eligibility verification system", url: "https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-272/section-272.8" },
    { id: 4, title: "Merative Cúram: Integrated eligibility and enrollment", url: "https://www.merative.com/curam/integrated-eligibility-enrollment" },
    { id: 5, title: "Conduent BenePath suite announcement (2022)", url: "https://www.news.conduent.com/news/conduent-introduces-benepath-xae-suite-of-solutions-to-assist-states-with-eligibility-and-enrollment-for-medicaid-snap-and-other-benefit-programs" },
    { id: 6, title: "Deloitte HHS NextGen", url: "https://www.deloitte.com/us/en/Industries/government-public/about/hhs-nextgen-platform.html" },
    { id: 7, title: "Maximus Medicaid solutions for state agencies", url: "https://maximus.com/state-and-local-government/medicaid" },
    { id: 8, title: "Vimo Medicaid Express announcement (2025)", url: "https://www.vimo.com/newsroom/2025/09/introducing-medicaid-express-modernizing-medicaid-chip-eligibility-and-enrollment" },
    { id: 9, title: "CHCS: Improving Applicant and State Staff Experiences (2026)", url: "https://www.chcs.org/media/Improving-Applicant-and-State-Staff-Experiences-During-Federal-Medicaid-Work-Requirements-1.pdf" },
    { id: 10, title: "Conduent 2025 Corporate Social Responsibility Report", url: "https://downloads.conduent.com/content/usa/en/document/Conduent-Corporate-Social-Responsibility-Report-2025.pdf" },
    { id: 11, title: "Maximus FY2025 Form 10-K", url: "https://www.sec.gov/Archives/edgar/data/1032220/000103222026000009/maximusinc_10kx2026xv1.pdf" },
    { id: 12, title: "CMS: Financial Eligibility Verification Requirements and Flexibilities", url: "https://www.medicaid.gov/federal-policy-guidance/downloads/cib11202024.pdf" },
    { id: 13, title: "CMS 2026 vendor offers for Medicaid system improvements", url: "https://www.cms.gov/newsroom/fact-sheets/fact-sheet-pledges-medicaid-technology-companies-support-community-engagement-implementation-related" },
    { id: 14, title: "Cúram third-party review listing", url: "https://topbusinesssoftware.com/products/Curam/reviews" },
  ],
  repositoryNote:
    "This workspace's source was reviewed directly. Separate live codebases were also inspected at their current default-branch heads; their features are not assumed to be integrated here. See the code-coverage appendix for scope, model qualifications, connected-source checks, and audit limits.",
  portfolioAudit: {
    summary:
      "The competitive position depends on which product is being discussed. This imported app is a verification overlay; JAWN and QC Platform are separate, broader codebases.",
    codebases: [
      {
        name: "Imported verification app",
        repository: "Nash0984/agency-benefits-and-tax-platform-jawn",
        location: "This Replit workspace; app source at the repository root",
        status: "Current Replit workspace source reviewed",
        detail:
          "Synthetic SNAP income and evidence workflows, applicant access, partner consent, caseworker review, exemptions, staff controls, and agency isolation. Its adapter registry is not wired to those flows; Medicaid and live provider connections are absent here.",
      },
      {
        name: "JAWN (jawnarch)",
        repository: "Nash0984/jawnarch",
        location:
          "Separate monorepo; relevant projects live under artifacts/jawn-iee, artifacts/jawn-benefits-portal, artifacts/jawn-benefits-mobile, and artifacts/jawn-quality-control",
        status: "Live default-branch code inspected; HEAD dated November 9, 2026",
        detail:
          "The monorepo contains distinct app projects for integrated eligibility, the benefits portal, mobile, and quality control. It also contains Philadelphia Homestead, LOOP, and senior tax-freeze rules, applicant pages, and submission routes. None is established as integrated into this imported app or deployed for an agency.",
      },
      {
        name: "QC Platform (qc_platform)",
        repository: "Nash0984/qc_platform",
        location: "Separate standalone repository; server/, portal/, and ml_pipeline/",
        status: "Live default-branch code inspected; HEAD dated November 9, 2026",
        detail:
          "A separate SNAP quality-control product includes advisory screening, pre-approval flags, fairness reporting, monitoring, and simple error-rate forecasts. Its pipeline register says seeded runs do not establish accuracy, final holdout testing has not run, and deployment is by request.",
      },
    ],
    predictive: [
      "In jawnarch, the jawn-iee project contains 12-program QC prediction services, SNAP tree advisories, churn/reapplication scores, forecasts, outcome logging/calibration, model cards, fairness/drift monitoring, and promotion gates under source/quality-control/prediction, with API routes in source/api/routes. The separate jawn-benefits-portal project contains the PredictiveAnalytics UI.",
      "Treat these as code capabilities, not proven outcomes: model cards describe calibrated priors and pending empirical metrics. Churn scores use stored trained weights only when enough labeled outcomes and valid parameters exist; otherwise the code falls back to literature-based priors. Production accuracy, live deployment, and measured fairness were not verified.",
      "In the separate qc_platform repository, server/domain contains second_look_train, second_look_elements, model_monitoring, and error_rate_forecast. ml_pipeline/build_public_qc.py builds public USDA data. Its pipeline register describes seeded model exercises, no final holdout, and no established model deployment.",
    ],
    connectedSources: [
      "Miro contains a JAWN/QC design-system board and a QC screen-map board. These are design references, not proof that screens ship.",
      "Notion portfolio pages are dated October 30–November 4 and marked unverified; they were used as discovery leads and checked against live repository code where possible.",
      "Google Drive metadata showed project documents and code archives. Archive contents and unrelated or sensitive-looking files were not opened or treated as live-code evidence.",
      "Linear surfaced a VITA Helper JAWN project and a tax-year issue; project tracking is not proof of implementation. Notion's cross-app search was unavailable at the current workspace access level, so connected-source discovery is incomplete.",
    ],
    positioning:
      "Keep the imported app distinct from JAWN and QC. Build a cross-level program-finding experience as a complementary overlay, with authority-specific determinations and handoffs; do not present portfolio breadth as one shipped product.",
    transferImplication:
      "No sibling code has been imported. The following pages recommend selective transfers in order, conditional on the listed prerequisites; none is yet an app feature. Each requires compatibility, license, dependency, security, tenant/auth/data-boundary, and synthetic-test review before adaptation. A transfer is not a switch that makes a feature live.",
    reuseCandidates: [
      {
        title: "Agency-level workload forecasting",
        source: "jawnarch, artifacts/jawn-iee/source/quality-control/prediction/forecasting.service.ts",
        benefit: "Forecast aggregate applications awaiting review to support agency staffing and queue planning; never score or rank applicants.",
        transfer: "Port only the pure exponential-smoothing and regression calculations into a small JavaScript module. Do not port its PostgreSQL/Drizzle query layer, database writes, or tenant service.",
        fit: "This app is plain Node.js with agency-specific SQLite stores. Build a new parameterized SQLite aggregate query over case dates/statuses; use the existing agency-selected store and reject cross-agency inputs.",
        validation: "Add node:test cases for empty/flat/rising series, missing days, horizons, date boundaries, and agency isolation. Back-test against a no-change baseline on synthetic aggregate data before displaying any forecast.",
        limits: "No dedicated forecast test file or repository-level license declaration was found in the inspected JAWN tree. You confirmed that you own both repositories. Preserve source notices and check third-party dependency terms at integration. Its seasonal factors and standard-deviation interval are not validated; do not transfer them or claim accuracy.",
        priority: "Best first candidate after reliable aggregate history exists; current data is synthetic, so do not present it as operational capacity guidance.",
      },
      {
        title: "Verification-check outcome monitoring",
        source: "qc_platform, server/domain/second_look_backtest.ts and model_monitoring.ts; tests in test/second_look_backtest.test.ts and test/model_monitoring.test.ts",
        benefit: "Measure whether a future evidence-quality flag helps staff, while showing uncertainty and refusing to judge thin samples.",
        transfer: "Reuse the pure Wilson interval and month-classification patterns only. Do not port the SNAP-specific ModelMonitoringService, QC labels, PostgreSQL access, agency policy, or alert plumbing.",
        fit: "First add an explicit, staff-adjudicated outcome for each synthetic evidence flag. Keep only agency-scoped aggregate counts; an eligibility approval/denial or generic audit event is not a model-quality label.",
        validation: "Test known synthetic true/false positives and negatives, missing outcomes, small samples, interval bounds, access roles, and agency isolation. Show rates and sample sizes; do not auto-block or rank applicants.",
        limits: "QC Platform source is marked LicenseRef-Proprietary; you confirmed that you own both repositories. Retain source notices and check contributor/dependency terms at integration. Revisit any thin-sample threshold for this workflow.",
        priority: "Second, after an assistive check and trustworthy verification-specific labels exist; do not use SNAP payment-error labels as substitutes.",
      },
      {
        title: "Independent model-approval gates",
        source: "jawnarch, artifacts/jawn-iee/source/quality-control/prediction/modelPromotion.gates.ts and modelPromotion.gates.test.ts",
        benefit: "When a predictive feature is introduced, prevent activation without a separate reviewer, documented reason, adequate task-specific quality evidence, fairness review, and drift checks.",
        transfer: "Port the pure gate function and its negative-case tests, not JAWN's prediction service or registry. Rewrite as JavaScript with node:test; this app has no TypeScript runtime or model registry today.",
        fit: "Map reviewer identity to the app's Clerk-backed staff roles and agency boundary. Require an explicit unavailable/blocked state until approval; model-specific thresholds must be chosen for the actual task.",
        validation: "Test missing/failed evidence, same-person trainer/reviewer, insufficient or risky fairness evidence, drift, and successful independent approval with synthetic fixtures.",
        limits: "No repository-level license declaration was found in the inspected JAWN tree; you confirmed that you own both repositories. Preserve source notices and check third-party dependency terms at integration. The gate is not a model, registry, or efficacy evidence; defer it until a predictive model is proposed.",
        priority: "Defer until the first ML/OCR model enters design; no model is currently in this app.",
      },
    ],
    transferPlanSummary:
      "Recommended sequence: (1) test aggregate workload forecasting with synthetic data, and keep it advisory until the agency approves use of operational aggregate history; (2) add verification-specific adjudication labels before any outcome monitor; (3) defer model promotion gates until an actual model is proposed. Keep each agency's data in its existing isolated SQLite store, use only aggregate counts for forecasts/monitoring, preserve source notices, and add no TypeScript or ML dependency.",
    philadelphiaTax: {
      summary:
        "The separate Nash0984/jawnarch monorepo has 13 PHL-coded seed records and local applicant pages/routes, but its coverage is not fully aligned. Current Philadelphia sources already offer a five-program property-tax application and one water-assistance application. Neither is integrated into this Replit app.",
      programs: [
        {
          name: "Homestead Exemption",
          code: "PHL_HOMESTEAD",
          source:
            "jawn-iee: source/api/db/authority/sources/axiomData/phl.rules.ts; source/engine/policy/parameters/phl_homestead.yaml; source/api/routes/phlCityPrograms.routes.ts. Applicant page: jawn-benefits-portal/source/pages/public/PhlHomesteadApplication.tsx.",
          detail:
            "The sister code models owner-occupied primary residence and a $100,000 assessed-value reduction. Its parameter source cites Ordinance No. 220730, effective tax year 2023.",
        },
        {
          name: "LOOP",
          code: "PHL_LOOP",
          source:
            "jawn-iee: source/engine/policy/adapters/jurisdictions/phl.rulesEngine.ts, source/api/db/authority/sources/axiomData/phl.rules.ts, and source/api/routes/phlCityPrograms.routes.ts. Applicant page: jawn-benefits-portal/source/pages/public/PhlLoopApplication.tsx.",
          detail:
            "The Longtime Owner Occupants Program has owner-occupancy, tenure, property-value, and assessment-increase conditions. The inspected rule-engine condition does not match its own two-part plain-language assessment-increase description.",
        },
        {
          name: "Senior Tax Freeze",
          code: "PHL_TAX_FREEZE / PHL_SENIOR_FREEZE",
          source:
            "jawn-iee: source/engine/policy/adapters/jurisdictions/phl.rulesEngine.ts and source/api/routes/phlCityPrograms.routes.ts. Applicant pages: jawn-benefits-portal/source/pages/public/PhlTaxFreezeApplication.tsx and PhlSeniorFreezeApplication.tsx.",
          detail:
            "The inspected code uses age, primary residence, and an annual-income limit. Program codes and citations differ across modules; verify the current official rule before reusing any amount.",
        },
      ],
      reusePlan:
        "Recommended first build: a cross-level program directory and source registry, with a clearly labeled handoff to Philadelphia's current five-in-one property-tax and single water-assistance applications. Do not duplicate those forms until an authorized integration path is established. Add in-app determinations only after each City rule, effective date, and legal audit requirement is verified; preserve separate SNAP/Medicaid rules and synthetic-only data.",
      safeguards: [
        "JAWN's catalog, page metadata, policy axioms, generic rule engine, and routes do not align. Its two tax-freeze identifiers do not map cleanly to the City's distinct Low-Income and Senior freezes, and the generic engine does not include Homestead.",
        "The sibling seed contains stale policy examples (including Homestead's tax-year-2023 value and 2024 income references). Do not carry its thresholds into this app; use the current official City source and effective date for each entry.",
        "The inspected local application routes accept loosely validated fields, and no focused PHL property-tax unit tests surfaced. New flows need strict allowlists, agency boundaries, audit controls, and synthetic boundary tests.",
      ],
    },
    cityProgramInventory: {
      groups: [
        {
          title: "Philadelphia property-tax application",
          items: [
            "Homestead Exemption",
            "Longtime Owner Occupants Program (LOOP)",
            "Low-Income Tax Freeze",
            "Senior Tax Freeze",
            "Real Estate Tax Installment Plan",
          ],
          status:
            "The City announced a single application for all five programs in October 2026. JAWN lacks a clear one-to-one mapping for the Low-Income Freeze and Installment Plan.",
          sourceLabel: "Philadelphia combined property-tax application (Oct. 23, 2026)",
          sourceUrl:
            "https://www.phila.gov/2026-10-23-use-a-simplified-application-to-reduce-your-property-taxes/",
        },
        {
          title: "Other Revenue and homeowner services",
          items: [
            "Owner-occupied Real Estate Tax Payment Agreement (OOPA)",
            "Real Estate Tax Deferral",
            "Active Duty Tax Credit",
            "Catastrophic-loss property assessment adjustment",
            "Nonprofit Real Estate Tax exemption",
            "Wage Tax refund",
            "BIRT small-business exemption",
          ],
          status:
            "These appear in current City Revenue service pages; some serve businesses or property owners rather than household-benefit applicants.",
          sourceLabel: "Philadelphia Department of Revenue: homeowner programs",
          sourceUrl:
            "https://www.phila.gov/departments/department-of-revenue/programs/for-homeowners",
        },
        {
          title: "Water, utilities, housing, and local services",
          items: [
            "Water Customer Assistance (including TAP and senior discount)",
            "JAWN water-program codes: TAP, WRAP, and SPLASH (current mapping needs review)",
            "Utility Emergency Services Fund (UESF; local partner, not City-only)",
            "Basic Systems Repair Program (BSRP)",
            "PHL City ID (municipal service)",
            "Tribal TANF referral/navigation (partner navigation, not City TANF)",
          ],
          status:
            "JAWN contains local intake pages and/or routes for these entries, but source ownership and current eligibility logic must be verified separately.",
          sourceLabel: "Philadelphia Water: customer assistance",
          sourceUrl:
            "https://www.phila.gov/services/payments-assistance-taxes/water-bills/water-bill-affordability-assistance-programs-payment-plans/apply-for-water-bill-customer-assistance",
        },
      ],
      crossLevel:
        "Bring federal, Pennsylvania, Philadelphia City, and local-partner options into one discovery and application journey. The long-term goal is complete applications submitted through each responsible authority's approved adapter; until an interface and permission are verified, official-site links remain handoffs. Keep each program's rules, evidence, determinations, audit requirements, and submission receipts separate.",
      scopeLimit:
        "This inventory covers programs found in the current JAWN PHL seed/pages/routes and current official Philadelphia Revenue and Water overview pages. It is not a census of all City services such as parks, permits, 311, or every department initiative.",
    },
    references: [
      {
        label: "JAWN live repository at inspected HEAD",
        url: "https://github.com/Nash0984/jawnarch/tree/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89",
      },
      {
        label: "QC Platform live repository at inspected HEAD",
        url: "https://github.com/Nash0984/qc_platform/tree/a648c15854a1ece720727159fc4665a963f85633",
      },
      {
        label: "JAWN and QC design-system board",
        url: "https://miro.com/app/board/uXjVERXoLV0=/",
      },
      {
        label: "QC Platform screen map",
        url: "https://miro.com/app/board/uXjVEUytc1k=/",
      },
      {
        label: "Philadelphia five-program property-tax application (2026)",
        url: "https://www.phila.gov/2026-10-23-use-a-simplified-application-to-reduce-your-property-taxes/",
      },
      {
        label: "Philadelphia Revenue homeowner programs",
        url: "https://www.phila.gov/departments/department-of-revenue/programs/for-homeowners",
      },
      {
        label: "Philadelphia Water customer assistance",
        url: "https://www.phila.gov/services/payments-assistance-taxes/water-bills/water-bill-affordability-assistance-programs-payment-plans/apply-for-water-bill-customer-assistance",
      },
    ],
  },
  githubFindings: {
    summary:
      "Focused GitHub search for public-benefit rules, applicant flows, reusable Node rules engines, and accessible government UI. Every candidate is considered for direct reuse when rights and fit allow, or otherwise for inspiration; popularity or public availability is not proof of production quality. No outside code was copied or run.",
    candidates: [
      {
        name: "Benefit Decision Toolkit",
        url: "https://github.com/CodeForPhilly/benefit-decision-toolkit",
        status: "MIT · 16 stars · 1,423 commits · active at inspected Nov 5, 2026 HEAD",
        fit: "Its DMN/FEEL pattern separates reusable eligibility checks from jurisdiction/program decisions, with APIs and next-step content. The current DMN library is Philadelphia property-tax help, not SNAP or Medicaid.",
        recommendation: "Use as a strong rule-authoring and source/next-step design reference. Do not import the whole Quarkus/Java + Solid/FormJS platform into this Node/SQLite app; reuse only a small MIT-licensed utility after a targeted fit review.",
      },
      {
        name: "json-rules-engine",
        url: "https://github.com/CacheControl/json-rules-engine",
        status: "ISC · 3,147 stars · 541 commits · source updated Feb 2026; latest GitHub release listed Nov 2023",
        fit: "A small Node rules engine for nested ALL/ANY conditions and asynchronous facts; its README states it avoids eval. It supplies generic mechanics, not benefits law, citations, or an eligibility calculation.",
        recommendation: "A copyable package candidate only for a synthetic side-by-side prototype if staff-authored conditional rules become a requirement. Do not replace the existing cited, date-versioned SNAP calculator; check current release and open issues before adoption.",
      },
      {
        name: "NYC Opportunity screening rules",
        url: "https://github.com/NYCOpportunity/benefits-screening-rules",
        secondaryUrl: "https://github.com/NYCOpportunity/ACCESS-NYC-Rules",
        status: "Official NYC projects; rules repositories updated in Oct/Nov 2026; no GitHub license identified",
        fit: "The Python screening-rules repo has a tests directory; the Drools repo organizes NYC SNAP and other program rules under source files such as accessnyc/rules/snap/SNAPAggregates.drl.",
        recommendation: "Use its jurisdiction-specific rule organization, change history, and test layout as inspiration. Do not transfer NYC policy values to Pennsylvania; direct code reuse needs rights confirmation because no license was identified.",
      },
      {
        name: "U.S. Web Design System",
        url: "https://github.com/uswds/uswds",
        status: "GSA design system · 7,240 stars · actively maintained",
        fit: "Accessible form components, error and status patterns, typography, and design tokens are relevant to applicant intake and staff review. It can inform the current HTML/CSS without a React rewrite.",
        recommendation: "Use its form, validation, and responsive-layout guidance as inspiration; selectively adopt individual components only after file-level license and asset checks. The repository combines public-domain GSA work with third-party assets under Apache, SIL OFL, MIT, and CC0 terms.",
      },
      {
        name: "Cal-ITP Benefits",
        url: "https://github.com/cal-itp/benefits",
        status: "Actively maintained government enrollment service · AGPL-3.0",
        fit: "Verifies a transit benefit and links the verified status to a contactless payment card. The separation of eligibility proof from the downstream partner transaction is a useful analogy for this app's partner-verification handoff.",
        recommendation: "Treat its workflow and integration code as a reuse candidate only if AGPL obligations are acceptable; otherwise adapt the separation of eligibility proof from partner transactions as inspiration. It does not supply SNAP/Medicaid rules.",
      },
    ],
    historical: [
      "CMSgov/BenefitAssist is BSD-3 and contains old Node.js benefit-rule code for SNAP and Medicaid, but GitHub archived it in 2020 and the last commit shown is May 2018. Its rule structures can inform historical design; its Node 10/Restify 7/Grunt-era dependencies and stale rules make it unsuitable as a runtime without extensive modernization and current policy sources.",
      "USDS/benefits-enrollment-prototype is a multi-benefit SNAP/Medicaid journey prototype, but its README says it is static and stores data only in sessionStorage; no license was identified. Use the journey as inspiration; do not transfer code without rights and a production data/security redesign.",
    ],
    productRecommendation:
      "Best return: retain this app's existing cited, effective-dated rules and add tests for each jurisdiction/program; borrow BDT's reusable-check organization and NYC's release/test discipline, but use official state sources. Improve applicant and staff screens with selected USWDS accessibility patterns. Prototype json-rules-engine only if rule authoring needs outgrow the current JSON configuration.",
  },
  limitations: [
    "This is a public-source snapshot, not a procurement assessment, product test, security certification, or legal interpretation.",
    "Vendor pages are marketing materials. Their customer counts, performance claims, and feature descriptions are not independent evaluations.",
    "No pricing for the reviewed enterprise platforms was publicly located in the sources reviewed. Request agency-specific proposals.",
    "No usable independent product-review corpus or customer interviews were available for this comparison. The Cúram review listing showed no ratings or reviews [14]. Weaknesses are framed as evidence gaps and risks, not competitor defects.",
    "The position map is directional and based on published scope, not verified architecture or measured usability.",
    "The PDF is not tagged for screen readers. The HTML preview provides semantic headings, a data table, and clickable source links.",
    "Sibling repositories were source-inspected at their current default-branch heads, but their applications were not run and their deployed production state was not verified.",
    "GitHub candidates were selected by relevance and source review, not a complete ecosystem survey. Stars and commit history do not prove security, accessibility, policy accuracy, procurement suitability, or production use.",
  ],
};
