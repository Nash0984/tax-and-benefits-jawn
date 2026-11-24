# Agency-scoped AI provider routing

## Current boundary

Server-side adapters exist for OpenAI, Anthropic, Google Gemini, xAI and OpenRouter in `src/ai/providerAdapters.js` and `src/ai/adapters/`. Registration requires a configured server credential and makes no model call itself. Agency settings and workflow controls determine whether a task may execute. Adapter code and fixture tests do not establish a successful live provider connection.

Task-specific callers include consent-bound SNAP income document extraction (`src/ai/incomeExtraction.js`) and bounded assistance for program-case evaluation and policy testing (`src/programs/`). The registry's task declarations are capabilities, not proof that every declaration has an end-to-end caller. Inspect the caller and its tests before extending or advertising a task. Models do not make final eligibility decisions or submit applications; deterministic checks and authorized human decisions remain authoritative.

## Adding a provider

Implement a server-side adapter and pass it to `createServer` as `aiProviderAdapters`. An adapter declares a stable provider ID, display name, capabilities, supported task IDs, a model-ID validator, and a server-only `generate` function. The registry rejects duplicate IDs, unknown capabilities/tasks, and adapters that cannot meet a task's required capabilities.

Do not accept provider URLs, API keys, or adapter code from a browser or client reference. Adapters obtain credentials from server-side environment configuration or an approved managed integration at runtime. The settings API stores no credentials and saving settings does not itself call an adapter.

## Agency configuration

Each tenant database stores its own provider profiles, optional active non-personal client/contract code, client-specific route overrides, and assignments for:

- `explanation`
- `document_assistance`
- `income_extraction`
- `translation`

The owner and agency administrators can manage only the agency selected by the existing exact-host router. The active code selects a matching override; unassigned tasks use the agency route. Client references are bounded metadata, are not included in the audit event, and are never sent to a model. Provider/profile/model identifiers are validated against registered server adapters; task routes are checked against declared capabilities. Updates use a revision number to reject stale writes.

## Portable provider setup

Install an approved server-side adapter in the host application and configure its credential through that host's protected secret store or approved provider integration. Keep the provider endpoint and credentials out of agency settings, browser requests, and case records. Confirm the adapter's supported task list and model IDs in the server registry before configuring a route. No live provider connection is implied by a saved profile.

## Owner recovery

AI settings use the existing administrator authorization and do not participate in authentication, owner assignment, rule selection, case access, or program routing. The owner remains an administrator and can sign in even when settings are malformed or an adapter disappears. In those cases, reads return a disabled configuration with a repair message; saving the displayed defaults replaces the broken settings.

## Requirements before invoking a model

When adding or changing a task caller, preserve a task-specific, least-privilege request contract; explicitly restrict data classification; separate official policy text and user data as untrusted; validate and encode model output; give the model no eligibility or submission tools; retain the workflow's protected, auditable model provenance without leaking payloads to general logs; and keep real applicant data disabled until privacy, consent, vendor terms, jurisdictional requirements, and security review are complete. Model failure must not block staff sign-in or silently alter a symbolic determination.
