export const report = {
  title: "A better verification layer for public benefits",
  subtitle: "Competitive landscape and human-centered product direction",
  date: "November 10, 2026",
  audience: "State and agency teams working across eligibility, verification, and applicant support",
  summary:
    "This development app should not position itself as a replacement for a state's integrated eligibility and enrollment system. Its credible opportunity is a focused, agency-controlled verification workspace that improves the handoff between applicants, community partners, caseworkers, and the system of record.",
  recommendations: [
    "Prototype one traceable applicant-to-worker evidence handoff: what is needed, why, the source and date, what was reviewed, and what happens next.",
    "Treat differentiation as unproven: established vendors already advertise verification hubs, data-source integrations, and reduced-price offers.",
    "Keep SNAP and Medicaid separate; prove one approved program-specific sandbox connection before connecting live providers or household data.",
  ],
  appSnapshot: [
    "Present: synthetic SNAP income calculation and review, applicant access codes and document upload, partner records and consent, exemption flows, staff access controls, audit history, agency isolation, and a synthetic support workspace.",
    "Not present: a live state IEE connection, an operational Medicaid workflow, provider-backed messaging, production authorization, or real-user validation.",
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
      work: "Map the applicant-to-worker journey with agency staff and community navigators. Prototype Proof Path + Evidence Card using synthetic records and separate SNAP/Medicaid journeys.",
      gate: "Five moderated task sessions across applicant/helper and staff roles; no real household or medical data.",
    },
    {
      phase: "2. Improve the prototype",
      timing: "After workflow validation",
      work: "Implement upload readiness feedback, true status explanations, evidence provenance, and next-action clarity. Add task-based tests across phone and desktop.",
      gate: "At least 4 of 5 participants complete the target task without coaching; workers can identify source, rule, and next action.",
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
    "Repository review covered the applicant, caseworker, partner, consent, support, staff-management, and agency adapter flows, plus docs/iee-adapter-foundation.md and docs/agency-isolation.md. The implementation notes explicitly state that the synthetic adapter is not wired to the UI, Medicaid is disabled, and no live state/vendor connection exists.",
  limitations: [
    "This is a public-source snapshot, not a procurement assessment, product test, security certification, or legal interpretation.",
    "Vendor pages are marketing materials. Their customer counts, performance claims, and feature descriptions are not independent evaluations.",
    "No pricing for the reviewed enterprise platforms was publicly located in the sources reviewed. Request agency-specific proposals.",
    "No usable independent product-review corpus or customer interviews were available for this comparison. The Cúram review listing showed no ratings or reviews [14]. Weaknesses are framed as evidence gaps and risks, not competitor defects.",
    "The position map is directional and based on published scope, not verified architecture or measured usability.",
    "The PDF is not tagged for screen readers. The HTML preview provides semantic headings, a data table, and clickable source links.",
  ],
};
