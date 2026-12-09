---
name: Public-benefits platform direction
description: Product goals for cross-level benefits navigation and auditable AI-assisted decisions.
---

The intended product is a nationwide social safety-net operating system, offering one coherent experience across federal, state, and local programs while keeping each program's rules, evidence, effective dates, outcomes, and administering authority distinct. Philadelphia's City assistance programs are included, not only Department of Revenue programs, but Philadelphia is neither the product boundary nor a standing priority over national integration.

Do not narrow the product or its testing to taxes, SNAP, or a workbench. It is an operational nationwide multi-program safety-net platform with applicant, partner, agency, and platform-owner journeys; taxes and individual benefit programs are parts of that broader scope.

**Why:** The owner explicitly corrected repeated narrowing to taxes/SNAP and a workbench after asking for realistic target-platform test data.

**How to apply:** Reconcile existing program and portfolio inventories before describing scope or producing fixtures. Cover broader service delivery, applications, evidence, review, submissions, renewal, notices, appeals, partners, and operational controls. Keep actual executable coverage and live authority connections distinct from target workflows, and do not claim that this repository's partial catalogs exhaust the national product.

Treat state agency procurement and real service operations as the product goal.
Do not benchmark only traditional benefits portals: include the services that
feed the journeys, income tax filing, Volunteer Income Tax Assistance (VITA),
and the staff and volunteer roles that perform the work. Compare JAWN directly
with previously identified alternatives for the same state job. The intended
distinction is white-label operation, transparency, maintainability, inspectable
rules and role permissions, and benefits/tax/administration subject-matter expertise.

**Why:** The owner explicitly said the goal is to sell a system that does the
state's job and competes with the researched products, not to present a big idea
or limit the product to traditional public benefits.

**How to apply:** Find and consolidate prior agents' evidence before starting
another scan. Include staff-facing workflows and distinguish implemented and
tested jobs, sibling capability, and goals; do not claim competitive or
procurement readiness without buyer-specific acceptance evidence.

The existing local program directory must be integrated into the broader program catalog, not maintained as an isolated product directory or discarded.

**Why:** The owner explicitly directed that the local directory be integrated with the broader one.

**How to apply:** Present local programs within the broader program-family structure while retaining each listing's real jurisdiction, responsible authority, source status and available next step. Do not flatten local programs into nationwide entitlements or imply a catalog family is an executable eligibility/filing integration.

The product direction is a neuro-symbolic platform with actual Z3 constraint solving and LLM assistance, with every AI action auditable. Apply rules-as-code across the platform: policies must be explicit, versioned, testable rule packages with cited source lineage and effective periods, evaluated by the shared symbolic engine with audited LLM assistance. Imported authority citations and natural-language topics are evidence inputs, not executable policy; do not infer or activate logic from them without an explicit rule encoding and tests. The user clarified that tenants and the owner may switch LLM assistance on or off at any time; this is an explicit control, not permission for silent fallback when an enabled provider fails. Authorized human staff always make the final eligibility decision; the system should do the preparatory work and produce decision-ready results, citations, natural-language explanations, and audit evidence. Deterministic JavaScript alone or an extraction adapter alone must not be represented as meeting the neuro-symbolic requirement. The user clarified that audibility means meeting applicable jurisdictional legal requirements for tax and benefit programs, both generally and in determinations. LLM-generated wording is not inherently deterministic: retain the exact model action record rather than promising repeat generation.

RAG is integral to the intended platform from inception: retrieved policy/source passages support a dynamic policy manual for case-file inquiries and eligibility guidance, alongside deterministic rules-engine evaluation. Human oversight verifies responses against primary sources. This is a product requirement, not evidence that a particular repository already implements the full retrieval path.

**Why:** The owner explicitly clarified the role of RAG, the deterministic rules engine, and human source verification.

**How to apply:** Trace source ingestion, chunk creation, retrieval, provider transport, persistence, output/audit records, and tenant/jurisdiction boundaries in executable code and actual storage catalogs. Do not infer where provider-side or application-side chunks are stored from the architecture description or provider name.

The owner clarified that IEE is a government-defined type of software, not by itself a named agency endpoint or this application's internal rules engine. Assess JAWN's own eligibility-system workflows separately from any connection to a specific agency system.

**Why:** The code's adapter-shaped interface led to an incorrect assumption that “the IEE” meant a particular external system.

**How to apply:** Do not connect the app to an unspecified IEE or treat an adapter as the rules engine. Identify a specific external interface before proposing interoperability; separately evaluate the product's own eligibility and casework capabilities against the government-defined software category.

The owner states that rules-as-code is always the policy answer; source procedures and records establish provenance and case-specific facts, not an alternate answer to the policy question.

**Why:** The owner explicitly clarified that rules-as-code is always the answer.

**How to apply:** Resolve and execute the package for the program, jurisdiction, and applicable date. Keep an individual's record-derived facts, including unknown or unverified values, separate from the encoded policy and never turn uncertainty into an automatic denial.

Income verification is a first-class competitive capability and must be neuro-symbolic end to end: model-assisted extraction may propose evidence facts, but program-specific symbolic rules must validate them, explain conflicts, cite authoritative sources, and route uncertainty to staff. Do not treat an extracted document or confidence score as verified income.

Use shared rules-engine infrastructure for policy/compliance evaluation across income services, document-derived facts, eligibility, exemptions, and QC, while retaining separate authorized data and program/jurisdiction rule packages. Pure OCR/classification may produce candidates without making a compliance determination, but its AI actions must still be auditable.

The owner wants both delivery options for the shared evaluator: an in-process package and a separately hosted evaluator service. They must run the same evaluator implementation against a pinned, locally available rules release; the service must not become a second rules engine.

**Why:** The owner explicitly said both options should be available for this product.

**How to apply:** Keep one typed evaluator core and expose package and service boundaries around it. Preserve the same rule release, provenance, inputs, proof, and error semantics in both modes. Verify the service's authentication, agency boundary, hosting, availability, and case-data handling before using it; do not invent an agency-level mode switch without a verified product need.

Resident and community-partner evidence are channels into one case-scoped agency review service, not separate decision systems. Keep source identity, partner organizational signature, and partner-specific consent distinct; no submitted claim changes case facts or determines eligibility before an authorized staff review.

**Why:** The owner clarified that residents and community partners may submit varied evidence through modular channels, with agency staff evaluating what was sent. Partner accounts and organization signatures are separate controls.

**How to apply:** Bind every submission to the exact agency, case, program, and jurisdiction. Apply only fields the source is authorized to assert, preserve the submitted record and review history, and keep submissions pending until staff review. Structured case statements are not document uploads; real file intake still requires an approved program/jurisdiction retention policy and storage controls.

The intended end state is complete applications submitted to the responsible governing authorities, not only eligibility discovery or links to external sites. Test data is a development constraint, not a demo-only product scope; the user expects functional, production-intended software. Development must remain test-data-only. Configured jurisdictions are not themselves evidence that content came directly from or is endorsed by a state government. Actual transmission must wait for each authority's approved interface and documented permission, consent, and data-handling requirements.

The owner explicitly defines the intended scope as a real state integrated eligibility system plus tax filing, preparation, and administration, with capabilities comparable to direct filing, commercial products such as TurboTax and TaxSlayer, and VITA software. Those are target capabilities and workflow references, not evidence of affiliation, endorsement, IRS approval, open interfaces, or current authorization. Distinguish tax return information under IRC 7216 from FTI under IRC 6103: taxpayer-provided preparation data can be protected tax return information before IRS receipt makes it FTI.

**Why:** The owner clarified that the product is intended to span state eligibility and serious tax-preparation/filing workflows, not just an agency case register or eligibility portal.

**How to apply:** Design benefit eligibility, tax preparation, tax administration, volunteer/VITA, and filing as explicitly bounded workflows with their own authorities, consent, access, audit, retention, and data-flow requirements. Preserve agency and program isolation; never assume the tax and benefits domains may share records or a database. Verify requirements and agreements for each state program, e-file role, VITA partnership, and FTI flow. Keep development test-data-only, and do not present IRS Direct File as an open third-party interface without evidence.

The owner requires feature-by-feature coverage of TurboTax, TaxSlayer's site administration and tax filing tools, IRS Direct File, GetYourRefund, and real integrated eligibility systems. Benefits discovery and connection are a central part of the product, not a tax add-on. Treat features the owner expects to already exist as leads to verify across the JAWN family; an unlocated feature is not an absence finding.

**Why:** The owner explicitly made full functional coverage mandatory and said substantial capabilities may already exist across the family.

**How to apply:** Compare against documented product editions, filing years, roles, and journeys. Start from existing inventories and check implementation artifacts, routes, stored records and runtime evidence. Separate source found, working in its original service, working in the shared experience, and unresolved. Ask the owner for a specific lead only after looking for it; do not rebuild or announce parity based on labels.

Do not present a missing authority interface as an intended product limitation. State the current test or connection status at the point where it matters, while describing complete official application submission as a core product capability still requiring approved integrations.

**Why:** The user explicitly corrected the wording that the product does not submit applications; that was never the product intent.

**How to apply:** Keep simulations clearly labeled and never imply an official filing or receipt occurred. Frame absent agency integrations as implementation and authorization work, not as the product's intended boundary.

Hosting an application is a useful service, but it does not fulfill the product's obligation to provide a complete, interactive experience for each service and its users. Tax and benefits cross-movement belongs inside one JAWN resident experience; legal boundaries govern the underlying program records, roles, authorities, and data flows, not whether residents must use separate products. Location must resolve the applicable federal, state, county, and city service scopes without flattening those boundaries or changing the shared design.

**Why:** The owner clarified that keeping program records and legal authorities distinct must not be misread as requiring separate resident experiences or redesigning the shared entry point.

**How to apply:** Preserve the unified resident entry and current design language. Resolve geography and program applicability behind it, while keeping each program's authority, role, consent, records, and status semantics scoped. Connect workflows where the user journey calls for it; do not replace the complete product with a referral, and do not infer national runtime coverage from portfolio source files.

The product is bought and operated by separate agencies, so white-label capability is a core product requirement throughout applicant and staff workflows, not a cosmetic afterthought. Each agency needs its own configured identity and authorized programs, roles, service details, and approved connections. A shared application spanning programs from different agencies must respect each agency's authority, tenant boundary, consent, and agreements; one agency's configuration must not imply another's access or approval.

**Why:** The user requires a coherent platform and explicitly directed that every page share one well-designed visual language, while the project is intended to support white-label agencies.

**How to apply:** Maintain one accessible design system while configuring each agency's permitted branding and workflows through tenant settings. Verify agency-specific authority, role, consent, and interface requirements before enabling cross-agency data use or submissions.

The desired resident experience is one shared application and intake flow across programs and localities. Each program needs its own exact, rules-as-code workflow and interview; the integrated application composes applicable interviews dynamically. This does not establish blanket permission to share applicant data among programs or reuse facts and documents across tracks. Verify each program's legal authority, disclosures, consent, and data-handling requirements before reusing or disclosing information. Keep the `qc_platform` sidecar separate from this applicant platform and inspect its actual integration boundaries before proposing a connection.

**Why:** The owner clarified that each program needs its own specific workflow while all programs also belong in one dynamic integrated application.

**How to apply:** Design one coherent dynamic intake experience while retaining program-scoped records, rules-as-code, authorities, and decisions. Reuse an answer across programs only after verifying the applicable legal basis, disclosure, consent, and handling rules; otherwise collect it separately. Do not treat a shared form as proof that one program may access another program's records.

The user wants multiple LLM provider options rather than a single-provider commitment. Follow [the provider-routing constraints](ai-provider-routing.md); determine adapter availability and tenant selections from current code and configuration rather than old setup notes.

Provider settings should support both agency-level controls and task-specific provider choices, while preserving the owner's independent sign-in and ability to recover settings.

The owner explicitly approved preserving the current app's existing ABAWD removed-exemption behavior unchanged. This approval applies to the current rules-as-code package, not to adding new exclusions or rejecting other imported rules.

**Why:** The owner requires chat-popup approval before any rule is rejected, and specifically chose to keep the existing ABAWD logic rather than reopen it.

**How to apply:** Keep the current package intact. Obtain separate owner approval through the chat popup before adding, removing, suppressing, or rejecting any other rule.

The owner says that project content they asked to include in the repository is approved by them. Treat that as owner approval for project use and owner-reviewed evaluations, not as independent verification of every citation or legal interpretation; preserve explicit unresolved and unverified flags.

**Why:** The owner clarified that repository material included at their request is approved, and identified themself as the policy expert and owner.

**How to apply:** Attribute this approval to the owner, not an independent reviewer. Do not erase source-verification status, legal ambiguities, or scope limitations unless the owner separately resolves them.

The United States social safety-net OS must integrate the relevant rules and workflows gathered across the authorized portfolio. It must provide a first-class MCP service across the entire platform alongside the human-facing application. MCP is a required interface, not the product boundary or a replacement for the complete application. Historical descriptions of a small SNAP-only tool are not current capability assessments.

Do not dismiss cross-program failures or packages as unrelated because they sit outside the immediate route or module. They belong to the same product and can affect connected eligibility, evidence, navigation, and service delivery; trace the relationship across the platform before describing impact.

**Why:** The owner corrected calling a connected cross-program package unrelated during a shared SNAP validation regression.

**How to apply:** When changing a shared schema, rule engine, case workflow, or portfolio source, inspect the affected program relationships and run representative cross-program tests. Describe whether the defect is local to one route or crosses service boundaries without implying that other programs are disconnected from the product.

“Workbench” can describe a staff interface, not the scope or positioning of the whole product. The owner explicitly rejects reducing the platform to a dashboard or workbench.

**Why:** The owner explicitly named the product as the United States social safety net OS MCP and stated that it should make the broader rule collection available across jurisdictions.

**How to apply:** Do not treat a historical SNAP-only description as the platform's current capability inventory or intended boundary. Treat repository and Drive inventories as source evidence, not automatic runtime coverage. Reconcile relevant versions and provenance, preserve program/jurisdiction/effective-date boundaries, and verify the rule encoding against its authority and tests before presenting it as an authoritative answer. Preserve documented prior verification and owner approvals; investigate material staleness or missing evidence rather than automatically restarting review. Additional independent human approval is a requirement only where the applicable policy, law, contract, or accepted workflow calls for it. Describe verified current support separately from the intended end state.

The owner states that extensive, potentially nationwide program, jurisdiction, rules-as-code, engine, and workflow work exists across sibling projects and research, and that this app's purpose is to bring that US safety-net work together. A local package gap is not evidence of a gap in the broader corpus; the overall catalog must still be reconciled before claiming full coverage. A platform-wide MCP service is required, but it is not the boundary of the platform's capabilities.

**Why:** The owner directed that the entire platform include an MCP service, while also correcting repeated underestimation of portfolio scope and rejecting a generic MCP that replaces the product or duplicates existing work.

**How to apply:** Start from prior repository, Drive, and connected-service inventories and audits. When local packages have evidence gaps, list those exact records and reconcile them with existing portfolio research and source material; do not ask the owner to reconstruct work already available. Maintain an evidence ledger of sources inspected and pending, with project, revision/date, artifact family, evidence status, and known omissions. Trace existing application MCP entry points and relevant portfolio implementations before changing them. Build one role- and agency-scoped platform MCP capability layer over the same application services used by human workflows; keep standard transport adapters from duplicating business logic, and do not mistake assistant-only MCP connections for application runtime. Reconcile historical claims against current sources and never call a portfolio search exhaustive while its indexes or source sets are known to be incomplete.

NYC's Benefits Platform is a product reference: it pairs a public benefits/program information dataset with a screening API that applies machine-readable eligibility criteria. The owner wants a comparable nationwide service delivered through MCP, extended with neuro-symbolic reasoning and as many useful MCP capabilities as can be supported, aiming for the broadest defensible coverage.

**Why:** The owner explicitly pointed to NYC's benefits-screening model as the reference for a United States social safety net OS MCP, not merely as a competitor comparison.

**How to apply:** Design both the discoverable program/catalog layer and the rule-backed screening/explanation layer. Add MCP tools for applicable rule lookup, screening/calculation, provenance and dated citations, coverage gaps, and safe next steps as evidence and integrations permit. Do not label NYC's existing API an MCP or claim national coverage from catalog size alone.

The owner's LinkedIn screenshot refers to BetaNYC's `ny-data-registry-mcp`, not the NYC Benefits Screening API. BetaNYC's MCP catalogs New York data portals, searches indexed dataset metadata, explains how to query a source, and hands off retrieval to a specialized MCP; it complements rather than replaces those query services.

**Why:** The user corrected the reference and asked that this example be understood alongside the NYC screening model and the Urban Institute screener research.

**How to apply:** For the national safety-net MCP, combine a broad program/rule catalog with source and data-service discovery, neuro-symbolic screening, citations, coverage states, and carefully scoped handoffs. Distinguish rules merely cataloged from rules reviewed, executable, and available through a runtime tool; do not claim applicant/benefit coverage from source-count metrics.

Policy parameters must not be hard-coded in application logic. Maintain regularly updated, source-cited, jurisdiction/program-specific, effective-dated policy versions with an approval history; retain the exact version used for each decision. Treat changes as reviewed policy updates, not silent replacements of historical values.

**Why:** The user explicitly said policy parameters require regular updates and must not be hard-coded. They also require comparison with sibling implementations without assuming those implementations are technically or legally correct.

**How to apply:** Keep policy values separate from engine code; validate new versions and boundary cases before activation, preserve source provenance and old versions, and do not confuse a solver proving consequences of an encoding with proof that the encoding accurately covers the law.

All programs in all jurisdictions need workflows. Federal and jurisdiction rules-as-code must both be used where they apply; do not make policy lookups from static code files. Search relevant rule-candidate folders and files before treating a rule or program as absent, but do not activate candidate material without checking its controlling authority, scope, and effective period.

**Why:** The owner reminded us that additional rule-candidate folders and files contain material to extract into rules-as-code.

**How to apply:** Inspect relevant candidate material across available file formats, compare it with current official sources and records, and keep unsupported or conflicting content unresolved rather than treating a candidate as approved policy.

Code casing has no semantic effect for program and jurisdiction identifiers. Searches, lookups, joins, and comparisons must match codes without regard to case; do not discard valid rule shapes because their identifiers use different casing. Preserve source identifiers in stored or displayed records where needed.

**Why:** The owner explicitly clarified that casing must not affect program, jurisdiction, or other code matching.

**How to apply:** Normalize or use case-insensitive comparison at lookup boundaries across configuration, catalogs, stored records, rules, tests, and reports. Never infer that a code, parameter, or rule shape is absent from a case-sensitive search.

Jurisdiction policy must compose all applicable parameter layers, including federal, state, local, and other jurisdictional divisions. Some programs apply multiple layers at the same time.

**Why:** The owner clarified that program rules may contain simultaneous parameters from several jurisdiction levels.

**How to apply:** Resolve dated policy by scope and include every applicable layer; do not replace a federal-plus-state model with a single jurisdiction choice or assume every program has the same layering.

Every rule version must retain its geographic jurisdiction and separately identify its issuer and administrator with source references. A legacy `agency` value cannot establish which role it means.

**Why:** The owner clarified that each rule has geographic authority and that issuing and administering authority are separate.

**How to apply:** Keep geography, issuer, administrator, and each role's source reference explicit on the dated rule version. Map older fields only when source evidence establishes the role; otherwise show the source record for review without producing a policy outcome.

The owner states that New York City administers benefit programs that many states usually administer.

**Why:** The owner clarified NYC's administering role when its geographic SNAP parameters were mistaken for conflicting state policies.

**How to apply:** Treat NYC as a distinct jurisdictional administrator where its governing rules and service structure say so. Preserve NYC-specific parameters and roles alongside applicable New York and federal rules; do not infer that all NYC programs share the same authority structure.

**Why:** The owner clarified that jurisdiction policy parameters can differ from the federal base and that the existing durable records should be reused.

**How to apply:** Find the dated federal and jurisdiction source records in the durable evidence, distinguish usable values from citations, and resolve versioned parameters from governed data at runtime. An unverified jurisdiction value is not a federal default or proof that the jurisdiction lacks a workflow.

Document retention belongs in the same versioned program- and jurisdiction-scoped rules, not in a global application default. Record the controlling policy on each uploaded document; distinguish applicant consent withdrawal (access restriction) from the legal retention deadline (deletion). Require cited federal and applicable state/local authorities before activating a state-scoped schedule. NIST media-sanitization guidance informs deletion procedures, not retention duration; do not apply IRS tax schedules to benefit records.

**Why:** The user explicitly directed that document retention follow federal, state, program, agency, and jurisdiction rules through the comprehensive rules engine, and distinguished tax and NIST requirements.

**How to apply:** Keep real uploads disabled until an approved, effective policy exists; preserve the policy version and audit deletion; separately verify storage and backup sanitization/expiration before handling real documents.

Federal authority sources may be referenced by multiple program packages, but SNAP and Medicaid keep separate rules and workflows. Model state and local variation as explicit jurisdiction-scoped additions or overlays; retain grouped or ambiguous source labels until their scope is resolved.

**Why:** The owner directed that federal rules-as-code be organized in line with established repository patterns while preserving distinct program workflows and all existing authority records.

**How to apply:** Treat source-to-package placement as a reversible, non-executable candidate until reviewed. Do not infer a program, split a grouped jurisdiction, reject a rule, or activate policy from a citation or topic label alone.

Use the multiple Philadelphia program mappings as distinct tests of rules-as-code composition. Present applicable Pennsylvania and Philadelphia City services together in one resident application and intake experience. Residents should be able to apply across relevant programs and localities without being forced to choose only one locality. Keep each program's legal requirements, case record, facts, rules, authorities, and outcome distinct; a shared intake must satisfy each program's requirements rather than flatten them. Each program may need its own local, state, and federal authorities, executable rules, and effective-dated policy parameters; combine policy layers only when that program's authority requires it. Philadelphia is one useful test set, not a template to copy blindly to every program or jurisdiction.

**Why:** The owner clarified that Philadelphia workflows must coexist with state and other locality workflows, and that one shared application and intake—not merely a directory of separate links—is the desired end state. The Philadelphia programs, alongside Cook County/Chicago and NYC examples, demonstrate why program-specific mappings and governed policy data matter.

**How to apply:** Present applicable programs and localities through one shared intake. Verify each program's authority chain, application requirements, permitted data use, parameters, dates, executable logic, and workflow independently. Keep program-specific case records and rule evaluations distinct, and test each against its own requirements. A solver can prove consequences of encoded rules, but cannot prove the rules or parameters are complete or legally correct.

Before deciding how rules connect to casework, inspect the existing shared application and rules-as-code materials in the authorized project directories. Do not infer how programs or localities may combine: find and follow the encoded rules and their governing sources. Consult existing inventories, registers, and reviewed outputs; reuse applicable prior work and recorded source versions. If the needed local project directory is unknown, ask the owner for it rather than searching GitHub or outside services.

**Why:** The owner says the existing shared application establishes the structure and that rules-as-code materials determine how programs fit together; they corrected repeated duplicate discovery and prohibit using external repositories or services as substitutes for the project-local source.

**How to apply:** Inspect the shared application's executable code and local rules-as-code materials together before wiring casework. Trace the relevant source authorities, effective dates, program and locality relationships, executable constraints, and existing tests. Ask for the exact Replit project directory if it is not available in the current workspace. State unresolved source or implementation gaps instead of filling them with assumptions.

**Why:** The user explicitly said the platform should cover all City programs, combine federal/state/local programs in one experience, use neuro-symbolic methods with LLMs, make income verification a competitive strength, meet jurisdictional legal auditability requirements, submit completed applications to governing authorities, support many model providers, and preserve owner access. They also clarified there is no actual client/agency data and configured jurisdictions are not evidence of direct state-government sourcing. They later corrected the data-sharing assumption: separate programs must not share applicant data, and the separate QC platform is intended as a sidecar on state enterprise systems.

**How to apply:** Map and verify authoritative program sources before implementation; do not infer government endorsement from a configured jurisdiction. Present related programs together without merging their applicant data, evidence, rules, or decisions. Keep test fixtures program-scoped too. For income verification, preserve source, period, consent, provenance, and corrections; use validated model extraction only as an assistive input to program-specific symbolic checks, and route missing, conflicting, or uncertain evidence to a human. Do not copy a sibling project's thresholds or claim external feeds are live without primary-source policy approval, provider access, and an integration agreement. Before integrating `qc_platform`, inspect its live interfaces and keep it a separately authorized, least-privilege sidecar for a state enterprise system; do not assume it receives or writes data across program stores. Keep outcomes reproducible and show applicable policy source/version, calculation facts, and review history. Verify jurisdictional legal requirements before enabling a tax or benefit determination, and define the LLM's role so its inputs, outputs, and influence can be audited. Keep provider choices configurable and auditable, with owner sign-in and settings recovery independent of provider health; build and test with test fixtures, label external links as handoffs, and never represent a simulation as an official submission.

Residents require a persistent personal account and usable workspace comparable
to an IEE, Direct File or TurboTax account experience; access codes alone are not
the intended finished account model.

**Why:** The owner explicitly clarified this requirement on 2026-11-17, overriding
an earlier code-only selection.

**How to apply:** Preserve working code-based access during transition, but treat
it as an optional secure case-linking/access mechanism rather than account
equivalence. Keep resident accounts agency-scoped and case permissions explicit;
do not infer access to a household or another program from authentication alone.

The owner describes this as a modular public-benefits platform: AI assistance,
plain-language guidance, language access, administrative-burden reduction,
rule-linked training, and QC should connect through the case lifecycle as
independent capabilities rather than compete with or replace it. Ground policy
and workflow behavior in cited authoritative sources and real program
applications; do not invent deadlines, required actions, or legal standards.
The owner also mentioned gamification for “PR reduction” and referred to an
end-to-end “Chorus and Butler core”; clarify those terms before implementing a
specific metric or module contract.

**Why:** The owner clarified that the operational casework is a shared foundation
for multiple independently integrated modules, and that prescribed government
actions must be based on researched standards rather than agent inference.

**How to apply:** Build reusable, scoped interfaces around the case lifecycle,
keep modules auditable and optional where appropriate, and verify policy claims
against the correct program/jurisdiction sources before encoding them. Surface
unresolved requirements for owner input instead of guessing, especially the
meaning of PR reduction and the Chorus/Butler integration boundary.
