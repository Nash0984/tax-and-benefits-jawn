---
name: Case lifecycle boundaries
description: Filing, human determinations, information requests and authority receipts have different administrative meanings.
---

Keep application filing separate from eligibility approval and packet forwarding.
Allow reported information to be filed before staff complete authoritative inputs;
never label a local receipt as an authority's acceptance.
Keep notice approval, publication to the linked resident account, resident
viewing, and external delivery evidence separate. In-app publication is a real
account workflow that can be built and tested with synthetic development data;
it must not be gated on external-channel paperwork or represented as legal
service. A prepared appeal handoff is not an external filing, scheduled
hearing, or hearing outcome. Do not treat a sourced deadline as applicable until
the program and jurisdiction have reviewed it.

**Why:** An inherited approval-gated forwarding flow can be mistaken for the only
way to file, incorrectly making a favorable eligibility decision a prerequisite
to lodging information. Reviewable drafts and local appeal requests also need
distinct meanings so staff approval or a local timestamp cannot be mistaken for
legal notice delivery or a completed hearing process. No external channel is
contacted by in-app publication.

**How to apply:** Preserve dated snapshots and prior receipts when correcting
cases. Information requests remain pending work, not final determinations.
Responses must require fresh auditable evaluation before staff decide. Do not
copy sibling lifecycle names or deadlines without checking their administrative
meaning, program scope and jurisdiction. Keep external delivery and hearing
authority actions separate from account publication and require the relevant
operational approvals before activating those external pathways.

**Rule:** Automate downstream in-app work from the existing authorized case
transition instead of adding independent release steps or hidden readiness flags.
Notice approval should publish atomically to the case owner's account; approval,
publication and viewing remain distinct evidence even when publication is automatic.

**Why:** The owner explicitly rejected agent-invented manual release steps:
they accumulate unnoticed blockers and administrative burden in development.

**How to apply:** Preserve necessary identity/agency authorization and human
determinations. Make failures visible and retry safely; do not add another staff
approval unless required by an identified policy or requested by the owner.

Keep review and draft saving free of filing or delivery side effects. A signed
multi-program filing should commit all local program records together and return
the same receipt on retry. External dispatch starts after that commit and has
its own independently verified outcome.

**Why:** The portfolio interview can start creating cases before the resident
signs. Copying that behavior risks premature dispatch or a partially filed
application that the resident retries without knowing what was saved.

**How to apply:** Reuse the interview and existing case workflow, but preserve a
single explicit filing action. Test abandonment before signature, duplicate
requests, and a failure after the first case write. Never treat test adapter
success as an authority receipt.

Keep interactive workflow guidance separate from recorded notices. A design
specification can describe a transition, but only the authorized transition
should create its notice.

**Why:** Current guidance can change, while resident and staff history must still
show the wording and outcome recorded at the time. A local simulation of filing
or acceptance is not evidence of action by an external authority.

**How to apply:** Save each versioned notice with its triggering state change,
preserve older wording, and show the actual next responsible role from current
state. Require separate permission for a post-filing screening even when an
accepted test return already exists.

Keep a proposed rule replacement comparison separate from recorded check evidence.

**Why:** A preview is a projection of saved facts under two rule versions, not a
recorded result. Changing how it is displayed must not make previously evaluated
inputs appear to have changed.

**How to apply:** Use the same input derivation as the evaluator, but keep preview
fields outside the fingerprinted case input and label past checks separately.

**Rule:** Treat evidence intake as a shared capability with distinct applicant and
community-partner channels. Applicants may provide evidence with a filing or add
it later. A partner submission is not a substitute for the application, and
evidence is sent to the authorized receiving agency, not to a program as though it
were an agency. The receiving agency's authorized staff evaluates submitted
evidence as part of verification; partners and integrations only submit it.
Medicaid community-engagement evidence must not inherit SNAP work-requirement
rules.

**Why:** The owner clarified that evidence submission must work across evidence
types and programs; each submission is addressed to the receiving agency, and
that agency evaluates it within the relevant verification process. Medicaid
community-engagement work is distinct from SNAP work-requirement rules.

**How to apply:** Reuse common evidence records, provenance, consent and review
controls, but bind each claim to its program, jurisdiction, case, authorized
submitter and effective rule version. Do not automatically reuse one submission
across programs or turn a partner record into an eligibility decision.

**Rule:** A resident may have separate cases for each program and jurisdiction.
Case facts, rule bindings, evidence review, and decisions remain attached to their
own case even when the cases belong to the same resident.

**Why:** The owner confirmed that case identity follows the program and jurisdiction,
not one all-purpose case for a resident.

**How to apply:** Keep resident identity distinct from case identity. Permit a
resident to access their separate cases without merging their program records,
authority rules, or staff review.

**Rule:** There is no DAF-facing system in scope for the supervisor workflow.

**Why:** The owner clarified that “DAF” was a typo, not a product or role.

**How to apply:** Do not treat older references to DAF as a requirement or
spend time trying to identify a system from the typo.
