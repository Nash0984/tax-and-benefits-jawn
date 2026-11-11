# Agency-scoped AI provider routing

## Current boundary

This is configuration infrastructure only. The production app registers no AI provider adapters, has no model invocation route, and makes no external model calls. The configured task names are future extension points, not enabled product features. The existing deterministic, source-linked SNAP calculation remains separate and authoritative.

## Adding a provider

Implement a server-side adapter and pass it to `createServer` as `aiProviderAdapters`. An adapter declares a stable provider ID, display name, capabilities, supported task IDs, a model-ID validator, and a server-only `generate` function. The registry rejects duplicate IDs, unknown capabilities/tasks, and adapters that cannot meet a task's required capabilities.

Do not accept provider URLs, API keys, or adapter code from a browser or client reference. A future adapter must obtain credentials from Replit Secrets or the approved managed integration at runtime. The current settings API intentionally stores no credentials and does not call an adapter.

## Agency configuration

Each tenant database stores its own provider profiles, optional non-personal client/contract reference, and assignments for:

- `explanation`
- `document_assistance`
- `translation`

The owner and agency administrators can manage only the agency selected by the existing exact-host router. Client references are bounded metadata, are not included in the audit event, and are never sent to a model. Provider/profile/model identifiers are validated against registered server adapters; task routes are checked against declared capabilities. Updates use a revision number to reject stale writes.

## Owner recovery

AI settings use the existing administrator authorization and do not participate in authentication, owner assignment, rule selection, case access, or program routing. The owner remains an administrator and can sign in even when settings are malformed or an adapter disappears. In those cases, reads return a disabled configuration with a repair message; saving the displayed defaults replaces the broken settings.

## Requirements before invoking a model

Before implementing a task caller, add a task-specific, least-privilege request contract; explicitly restrict data classification; separate official policy text and user data as untrusted; validate and encode model output; give the model no eligibility or submission tools; log only safe identifiers and model/configuration provenance; and keep real applicant data disabled until privacy, consent, vendor terms, jurisdictional requirements, and security review are complete. Model failure must not block staff sign-in or alter a symbolic determination.
