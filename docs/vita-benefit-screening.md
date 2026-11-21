# VITA-to-benefits test screening

In the development preview, sign in with a provisioned resident test account
and open its agency. On **Your applications → Find free tax preparation**,
**Try benefit screening with a test tax record** explains exactly what is
shared. Choosing **Give screening permission** records a 24-hour grant but
sends nothing. **Run test screening** returns a comparison, not an eligibility
determination, benefits application, tax filing receipt, or appointment.
The separate IRS locator remains available without this permission.

**Open the VITA test workflow** starts a persistent assisted or self-prepared
record. Test staff can prepare, independently review and coordinate the local
submission and acknowledgment; the resident confirms the test signature.
A rejected acknowledgment can be retried. After an accepted test acknowledgment,
the resident can grant new permission scoped to that practice record. The
original screening exercise remains separate and cannot grant case permission.
See the [VITA service design and notice guide](brand/vita-service-design.md)
for coverage of the original 11 screens and the in-app guide.

## Exchange and data boundaries

- The embedded development adapters reuse the outbound `jawn_vita_efile_diy`
  v1 contract and `jawn_iee` inbound boundary from `jawnarch`
  revision `a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89`. The outbound
  `ieeBenefitScreeningReferral.service.ts` and inbound
  `vitaBenefitReferralBoundary.routes.ts` are the donor references. The
  separate draft name `jawn.iee-vita-referral.v1` describes the other direction.
- The resident API requires verified development Clerk identity provenance,
  an active resident membership, and the current agency. Its browser requests
  cannot supply the source tax facts, grant lifetime, or receiving agency.
  The sender uses a separate test SQLite store for each agency; the receiver
  uses only that agency's existing SQLite store. The original HMAC message
  format is passed inside this application with a process-local signing key;
  no external service receives it and no public product receiver is exposed.
- The encrypted transport and legal approvals required for a standalone
  referral are not established here. Only the resident's opaque internal
  reference and test figures from the stored fictional return are sent.
  No real tax return, document, tax identifier, Clerk credential, or benefits
  interview answer is collected or forwarded.
- The receiver checks the exact signed message, agency and jurisdiction,
  grant lifetime and source consent before serving a result, including a retry.
  The same referral returns the original screening; changes to the signed
  payload are rejected. A result and its audit event commit together, with
  no payload in the audit event. Withdrawal and expiry block screening and
  result access; withdrawal does not claim to erase earlier test records.

## Federal and jurisdiction policy

The screening reads persisted, versioned rules-as-code values. Startup imports
the existing cited federal SNAP rule packages as public reference records, and
agency initialization stores each published jurisdiction income source
separately. The screening looks up both in the database for the agency's
jurisdiction and screening date; it does not read rules files or hard-code
thresholds in the sender, receiver, calculator, or UI. A source with no
published end date is only used through its recorded review date.

The two comparisons use the exact published monthly amounts—not a jurisdiction
percentage calculated from the federal table. Neither is an eligibility test:
tax adjusted gross income is not countable SNAP income. A missing dated
jurisdiction record is shown as unavailable even if a federal reference exists.
The referral makes no benefit estimate or other program determination. This
does not establish a complete policy or application workflow for every program
or every jurisdiction.

## Verification

- `node --test tests/vitaScreening.test.js` exercises all configured agencies
  with isolated test stores and checks invalid signatures, scope, changed
  payloads, exact retries, rollback, expiry, withdrawal, and a missing
  effective local reference. It supplies the verified identity boundary
  in the test HTTP server only.
- `node scripts/check-resident-development-browser.mjs --vita-screening`
  exercises real Clerk development sign-in and the California intake path in
  Chromium, including keyboard controls, reload, retry and withdrawal. It
  refuses to replace an already active permission on the test account.
