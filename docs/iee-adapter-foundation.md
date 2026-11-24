# State IEE adapter foundation

This is a development-only adapter boundary, not an integration with any state eligibility system.

**Scope:** This page describes only `src/eligibility/` and its synthetic exchange registry.
It does not inventory the separate rules-as-code program-case engine, Medicaid
packages, policy controls or submission workflows under `src/programs/`.

## What it establishes

- Agency profiles carry separate branding, state, environment, and per-program adapter/rule-set bindings.
- Startup validates the demo profiles against separately loaded SNAP and Medicaid rule-set catalogs; unknown, cross-program, or out-of-jurisdiction rule-set bindings fail closed. The bundled SNAP rule files cover 48 states and DC, not Alaska or Hawaii.
- The synthetic demo profiles enable SNAP only. Medicaid is explicitly disabled and cannot fall back to a SNAP adapter.
- Each adapter declares one program and one environment. The registry resolves only an explicit agency-and-program binding and refuses mismatches.
- Adapter requests and replies are allow-listed. Unexpected response fields are rejected rather than passed to pages or downstream services.
- The synthetic SNAP adapter uses fictional case references, in-memory receipts, idempotency checks, and no network calls or database writes.
- The intended live adapter connects the partner verification service to an agency's existing eligibility system; it is not a replacement eligibility system. Existing state data should be checked first, with partner records filling only documented gaps.

## Related integration opportunities

- Payroll-provider adapters are a separate integration from state IEE adapters. The existing `src/income/employerRecordSource.js` is the seam for them; a future applicant flow should show the retrieved data to the person and require the appropriate consent before submission, with document upload as a fallback.
- Partner hours and exemption records should only add qualifying evidence. They must not become failure reports or a risk score. Keep the agency's own verification sources first.
- Medicaid health evidence must not share SNAP authorization or adapters. Any direct health-data flow needs its own legal and security review; diagnosis details are not part of this foundation.
- Independent calculation comparisons and fiscal-year rule-change tests could strengthen SNAP accuracy. Research notes and dates still need primary-source verification, and any external rules engine needs a license review before adoption.

## What it does not establish

- No state IEE API, vendor protocol, identity provider, or case-management system is connected.
- This adapter registry implements no Medicaid determination or external data exchange; do not extend that limitation to other services.
- No Medicaid health facts, SNAP exemption facts, or ABAWD partner records are routed through this income-verification adapter.
- No applicant or caseworker flow treats the test adapter as a resident case connection. The case screen states that local filing and staff review do not transmit an application to an authority. There is no verified live IEE contract or connection in this app.
- The configured profiles are synthetic demonstrations, not valid agency configurations. Use only sample data in development.

Before a live adapter is built, define a state-specific contract from the agency's approved vendor documentation and sandbox, authentication and authorization requirements, allowed fields, error and retry behavior, idempotency, and audit requirements. Review data-sharing terms, accessibility, retention, encryption, backup/recovery, and security requirements before any real household information is introduced. Implement and test one adapter at a time against the same program-scoped conformance expectations.

The app validates the synthetic profiles on startup, but the current applicant and caseworker HTTP routes do not invoke the registry.
