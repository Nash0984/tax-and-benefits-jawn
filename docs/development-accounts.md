# Development account access

## Browser-check record lifecycle

`npm run development:check` owns one dedicated information-journey program case
per configured synthetic agency. Private runner code creates the case and its
ownership registry/audit entries in the same transaction, then exercises the
normal authenticated browser/API paths. No HTTP cleanup or ownership-registration
endpoint exists. Production mode and non-development Clerk instances are refused.

Reruns reuse only that registered case, resume an outstanding information request,
and reuse the renewal draft and submitted change report. After the first run,
change-report checks verify the retained submission and staff-review state rather
than creating another report. New information-request/response history remains
append-only. At most one case and two follow-up reports enter the ordinary staff
queues for this journey per agency, including interrupted runs.
The browser regression deliberately reopens the case after requesting information
and asserts the pending request is unchanged before completing the response.

Nothing is deleted or reset: unrelated fixtures, evidence, submissions, decisions,
resident links and the hash-chained audit history remain retained under their
existing rules. A missing record, inconsistent registry/audit provenance or changed
source package fails explicitly instead of adopting a record or allocating a
replacement. Old unregistered browser cases are not automatically adopted or
deleted; names and staff actors alone cannot establish ownership. Resolve these
through normal agency retention procedures. Do not edit the ownership registry to
force reuse or remove retained evidence to make a check pass.

## Use the interface

1. Sign in normally as the existing **platform owner**.
2. Open **Development accounts** on the workspace home page, or use the link in the owner console.
3. Choose an agency and provisioned role, then select **Generate sign-in code**.
4. Use **Copy then sign out to use code**, or keep the owner console open and use another browser.
5. On **Sign in**, expand **Use a development account** and paste the code.

Codes are issued by Clerk, work once, and expire after five minutes. The owner can
generate another at any time. Code expiry does not disable the account or remove
platform ownership. Return to the owner account through its usual sign-in.
If clipboard permission is unavailable, copy the selected code manually and use
**I copied it; sign out**.

This interface is available only on the explicitly configured shared development
preview with Clerk development credentials. It cannot issue codes for the platform
owner, arbitrary Clerk users, disabled accounts or production identities.
Issuance is recorded in both audit trails; codes are not recorded.

## Operator maintenance

`npm run development:hydrate` provisions missing synthetic Clerk identities and
persistent agency workflows without replacing existing records or the platform owner.
`npm run development:credentials -- --agency california-demo` is an optional private,
interactive-terminal alternative for short-lived codes and fixture credential paths.
Do not paste credentials into chat or put them in URLs, source or shared logs.

`npm run development:check` exercises real provisioned Clerk sign-in and database-backed
agency screens. `npm run development:ui:check` separately tests owner-component
interactions with isolated authentication boundaries; it is not a live owner session.
