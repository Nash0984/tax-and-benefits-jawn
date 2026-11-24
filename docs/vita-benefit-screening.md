# VITA-to-benefits practice flow

## Current status

No tax-record source is connected in this application. Startup creates the
agency-scoped data structures but does not load tax figures. The resident and
staff pages explain that a practice return or screening cannot start until an
authorized source is connected. The code does not file a return with the IRS.

Automated tests load a separate fixture from
`tests/fixtures/vita-practice-return.json` into isolated test databases. That
fixture is not loaded into an agency database or used as a live account.
Screening results are comparisons, not eligibility decisions, benefit
applications, tax receipts, or appointments.

The [VITA service design and notice guide](brand/vita-service-design.md)
describes the planned practice screens and in-app guide.

## Exchange and data boundaries

- The embedded development adapters reuse the outbound `jawn_vita_efile_diy`
  v1 contract and `jawn_iee` inbound boundary from `jawnarch`
  revision `a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89`. The outbound
  `ieeBenefitScreeningReferral.service.ts` and inbound
  `vitaBenefitReferralBoundary.routes.ts` are the donor references. The
  separate draft name `jawn.iee-vita-referral.v1` describes the other direction.
- The resident API requires an active resident membership and the current
  agency. Its browser requests cannot supply tax facts, grant lifetime, or the
  receiving agency. Agency staff access uses their existing staff role and
  agency-owner assignment; no special preview account is created.
  The sender uses a separate test SQLite store for each agency; the receiver
  uses only that agency's existing SQLite store. The original HMAC message
  format is passed inside this application with a process-local signing key;
  no external service receives it and no public product receiver is exposed.
- The encrypted transport and legal approvals required for a standalone
  referral are not established here. The live application currently has no
  source record to send. No real tax return, document, tax identifier, Clerk
  credential, or benefits interview answer is collected or forwarded.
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
  effective local reference and verifies that startup leaves each agency
  without tax-record data. It uses isolated test identities; it does not prove
  a live Clerk sign-in.
