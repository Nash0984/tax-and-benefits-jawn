import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { appendAudit } from '../audit/auditLog.js';

const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');
const CLERK_ID = /^[A-Za-z0-9_-]{3,128}$/;
const APPLICATION_NUMBER = /^[0-9]{3,12}$/;
const PROGRAM_CASE_ID = /^[a-f0-9-]{36}$/i;
const PERSON_ID = /^[A-Za-z0-9-]{3,64}$/;

function exactFields(value, fields) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    Object.keys(value).every((key) => fields.includes(key))
  );
}

export function createResidentAccounts({
  db,
  agencyId,
  agencyName,
  jurisdictionCode,
  applicantAuth,
  personAuth,
  applications,
  programCases,
  clock = () => new Date(),
}) {
  const now = () => clock().toISOString();

  function validClerkId(clerkId) {
    if (typeof clerkId !== 'string' || !CLERK_ID.test(clerkId)) {
      throw new AppError(
        401,
        'resident_sign_in_required',
        'Sign in to your resident account to continue.',
      );
    }
    return clerkId;
  }

  function memberRow(clerkId) {
    return (
      db
        .prepare(
          `SELECT * FROM resident_memberships
      WHERE clerk_user_id=? AND agency_id=? AND disabled_at IS NULL`,
        )
        .get(validClerkId(clerkId), agencyId) ?? null
    );
  }

  function accountView(row) {
    return row
      ? {
          agencyId,
          agencyName: typeof agencyName === 'function' ? agencyName() : agencyName,
          jurisdictionCode,
          createdAt: row.created_at,
        }
      : null;
  }

  function account(clerkId) {
    return accountView(memberRow(clerkId));
  }

  function createAccount(clerkId) {
    const identity = validClerkId(clerkId);
    const at = now();
    const row = withTransaction(db, () => {
      const inserted = db
        .prepare(
          `INSERT OR IGNORE INTO resident_memberships (clerk_user_id,agency_id,created_at)
        VALUES(?,?,?)`,
        )
        .run(identity, agencyId, at);
      const membership = memberRow(identity);
      if (!membership)
        throw new AppError(
          409,
          'resident_account_unavailable',
          'This agency resident account is unavailable.',
        );
      if (inserted.changes)
        appendAudit(db, {
          actor: `resident:${identity}`,
          event: 'resident.account_opened',
          details: { agencyId },
          at,
        });
      return membership;
    });
    return accountView(row);
  }

  function requireMember(clerkId) {
    const row = memberRow(clerkId);
    if (!row)
      throw new AppError(
        403,
        'resident_account_required',
        'Open a resident account for this agency before linking an application.',
      );
    return row;
  }

  function storeLink(member, kind, key, proofMethod) {
    const at = now();
    return withTransaction(db, () => {
      const prior = db
        .prepare(
          `SELECT id,membership_id,proof_method AS proofMethod FROM resident_case_links
        WHERE case_kind=? AND case_key=? AND disabled_at IS NULL`,
        )
        .get(kind, key);
      if (prior && prior.membership_id !== member.id) {
        throw new AppError(
          409,
          'case_already_linked',
          'That record is already linked to a resident account. Contact the agency if you believe this is an error.',
        );
      }
      if (prior) {
        db.prepare(`UPDATE resident_case_links SET proofed_at=?,proof_method=?
          WHERE id=? AND membership_id=?`).run(at, proofMethod, prior.id, member.id);
        appendAudit(db, {
          actor: `resident:${member.clerk_user_id}`,
          event: 'resident.case_reverified',
          details: {
            agencyId, kind, caseKeyHash: sha256(key),
            previousProofMethod: prior.proofMethod, proofMethod,
          },
          at,
        });
        return { kind, id: key, linkedAt: at };
      }
      db.prepare(
        `INSERT INTO resident_case_links (membership_id,case_kind,case_key,proofed_at,proof_method,created_at)
        VALUES(?,?,?,?,?,?)`,
      ).run(member.id, kind, key, at, proofMethod, at);
      appendAudit(db, {
        actor: `resident:${member.clerk_user_id}`,
        event: 'resident.case_linked',
        ...(kind === 'income'
          ? {
              caseId:
                Number(
                  db.prepare('SELECT id FROM cases WHERE application_number=?').get(key)?.id,
                ) || null,
            }
          : {}),
        details: { agencyId, kind, caseKeyHash: sha256(key), proofMethod },
        at,
      });
      return { kind, id: key, linkedAt: at };
    });
  }

  function link(clerkId, body) {
    const member = requireMember(clerkId);
    if (body?.kind === 'income') {
      if (
        !exactFields(body, ['kind', 'applicationNumber', 'code']) ||
        typeof body.applicationNumber !== 'string' ||
        !APPLICATION_NUMBER.test(body.applicationNumber) ||
        typeof body.code !== 'string' ||
        body.code.length < 8 ||
        body.code.length > 64
      ) {
        throw new AppError(
          400,
          'invalid_case_link',
          'Enter an application number and the current one-time access code.',
        );
      }
      const proof = applicantAuth.signIn(body.applicationNumber, body.code);
      const verified = applicantAuth.applicationForToken(proof.token);
      applicantAuth.signOut(proof.token);
      if (!verified || verified.applicationNumber !== body.applicationNumber) {
        throw new AppError(
          401,
          'case_link_proof_failed',
          'The application number or access code is incorrect, expired, or already used.',
        );
      }
      return { link: storeLink(member, 'income', body.applicationNumber, 'applicant_access_code') };
    }
    if (body?.kind === 'program-case') {
      if (
        !exactFields(body, ['kind', 'caseId', 'personId', 'code']) ||
        typeof body.caseId !== 'string' ||
        !PROGRAM_CASE_ID.test(body.caseId) ||
        typeof body.personId !== 'string' ||
        !PERSON_ID.test(body.personId) ||
        typeof body.code !== 'string' ||
        body.code.length < 8 ||
        body.code.length > 64
      ) {
        throw new AppError(
          400,
          'invalid_case_link',
          'Enter the program case ID, person ID and current one-time access code.',
        );
      }
      const proof = personAuth.signIn(body.personId, body.code);
      personAuth.signOut(proof.token, { personId: proof.personId });
      if (proof.personId !== body.personId) {
        throw new AppError(
          401,
          'case_link_proof_failed',
          'The person ID or access code is incorrect, expired, or already used.',
        );
      }
      // Verify the exact case/person relationship in this agency's database;
      // no email, household matching, or cross-program inference is used.
      const match = db
        .prepare(
          `SELECT 1 FROM program_cases
        WHERE id=? AND agency_id=? AND person_id=?`,
        )
        .get(body.caseId, agencyId, proof.personId);
      if (!match)
        throw new AppError(
          401,
          'case_link_proof_failed',
          'The case could not be verified with those details.',
        );
      return { link: storeLink(member, 'program-case', body.caseId, 'person_access_code') };
    }
    throw new AppError(
      400,
      'invalid_case_link',
      'Choose one application type and provide its one-time proof of control.',
    );
  }

  function unlink(clerkId, kind, key) {
    const member = requireMember(clerkId);
    if (!['income', 'program-case'].includes(kind) || typeof key !== 'string' || key.length > 64) {
      throw new AppError(400, 'invalid_case_link', 'Choose a valid linked record.');
    }
    const at = now();
    const result = withTransaction(db, () => {
      const changed = db
        .prepare(
          `UPDATE resident_case_links SET disabled_at=?
        WHERE membership_id=? AND case_kind=? AND case_key=? AND disabled_at IS NULL`,
        )
        .run(at, member.id, kind, key);
      if (changed.changes)
        appendAudit(db, {
          actor: `resident:${member.clerk_user_id}`,
          event: 'resident.case_unlinked',
          details: { agencyId, kind, caseKeyHash: sha256(key) },
          at,
        });
      return changed.changes > 0;
    });
    if (!result)
      throw new AppError(
        404,
        'resident_link_not_found',
        'That linked record is not available in this account.',
      );
    return { unlinked: true };
  }

  function programLinks(member) {
    return db
      .prepare(
        `SELECT l.case_key AS caseId,c.person_id AS personId
      FROM resident_case_links l JOIN program_cases c ON c.id=l.case_key AND c.agency_id=?
      WHERE l.membership_id=? AND l.case_kind='program-case' AND l.disabled_at IS NULL
      ORDER BY l.created_at,l.id`,
      )
      .all(agencyId, member.id);
  }

  function personForClerk(clerkId, caseId = null) {
    const member = memberRow(clerkId);
    if (!member) return null;
    const links = programLinks(member);
    const selected = caseId === null ? links : links.filter((item) => item.caseId === caseId);
    if (caseId !== null && selected.length !== 1) return null;
    if (caseId === null && selected.length === 0) return null;
    return {
      ...(selected.length === 1 ? { personId: selected[0].personId } : {}),
      residentCaseLinks: selected.map(({ caseId: id, personId }) => ({ caseId: id, personId })),
      residentAccount: true,
    };
  }

  function incomeLink(clerkId, applicationNumber) {
    const member = memberRow(clerkId);
    if (!member) return false;
    return Boolean(
      db
        .prepare(
          `SELECT 1 FROM resident_case_links
      WHERE membership_id=? AND case_kind='income' AND case_key=? AND disabled_at IS NULL`,
        )
        .get(member.id, applicationNumber),
    );
  }

  function hasLink(clerkId, kind, key) {
    const member = memberRow(clerkId);
    return Boolean(
      member &&
      db
        .prepare(
          `SELECT 1 FROM resident_case_links
      WHERE membership_id=? AND case_kind=? AND case_key=? AND disabled_at IS NULL`,
        )
        .get(member.id, kind, key),
    );
  }

  function workspace(clerkId) {
    const member = memberRow(clerkId);
    if (!member) return { account: null, applications: [] };
    const linked = db
      .prepare(
        `SELECT case_kind,case_key FROM resident_case_links
      WHERE membership_id=? AND disabled_at IS NULL ORDER BY created_at,id`,
      )
      .all(member.id);
    const items = [];
    for (const item of linked) {
      if (item.case_kind === 'income') {
        const row = db
          .prepare(
            `SELECT id,application_number,applied_on,due_on,status
          FROM cases WHERE application_number=?`,
          )
          .get(item.case_key);
        if (!row) continue;
        const detail = applications.getApplication(row.application_number);
        const awaiting = detail.awaitingIncome;
        const consent = detail.latestIncomeConsent;
        items.push({
          kind: 'income',
          id: row.application_number,
          label: 'SNAP income application',
          program: 'SNAP',
          jurisdictionCode,
          state: row.status,
          progress: awaiting ? 'Income information requested' : 'Information sent for staff review',
          requests: awaiting
            ? [
                {
                  id: `income-${row.id}`,
                  items: ['Provide the requested SNAP income information.'],
                  dueOn: row.due_on,
                  status: 'open',
                },
              ]
            : [],
          receipts: [],
          nextAction: awaiting
            ? 'Provide or review your SNAP income information.'
            : 'Wait for agency staff to review your information.',
          continueUrl: `/apply.html?residentApplication=${encodeURIComponent(row.application_number)}`,
          consentStatus: consent ? (consent.revoked ? 'withdrawn' : 'active') : 'not_recorded',
          consentSource: consent?.sourceMode ?? null,
          appliedOn: row.applied_on,
          dueOn: row.due_on,
        });
        continue;
      }
      const row = db
        .prepare('SELECT person_id FROM program_cases WHERE id=? AND agency_id=?')
        .get(item.case_key, agencyId);
      if (!row) continue;
      const detail = programCases.applicantRead(item.case_key, { personId: row.person_id });
      items.push({
        kind: 'program-case',
        id: detail.id,
        label: detail.reference,
        program: detail.programCode,
        jurisdictionCode: detail.jurisdictionCode,
        state: detail.state,
        progress: detail.workflowState,
        requests: detail.informationRequests.filter(
          (request) => request.responsibleParty === 'applicant' && request.status === 'open',
        ),
        receipts: [
          ...detail.filings.map((filing) => ({
            id: filing.receiptId,
            at: filing.filedAt,
            authorityReceipt: false,
            kind: 'local-filing',
          })),
          ...detail.submissions.map((receipt) => ({
            id: receipt.receiptId,
            at: receipt.submittedAt,
            authorityReceipt: false,
            kind: 'synthetic-submission',
          })),
        ],
        nextAction: detail.noticeSummary?.unreadCount
          ? `You have ${detail.noticeSummary.unreadCount} new notice${detail.noticeSummary.unreadCount === 1 ? '' : 's'} to read.`
          : detail.nextStep,
        noticeSummary: detail.noticeSummary,
        continueUrl: `/program-cases.html?applicant=1&resident=1&case=${encodeURIComponent(detail.id)}`,
        evidenceStatus: detail.evidence.map((evidence) => ({
          source: evidence.sourceType,
          status: evidence.status,
          ...(evidence.sourceType === 'community_partner' ? {
            consentStatus: evidence.consentActive ? 'active' : 'not_active',
          } : {}),
        })),
      });
    }
    return { account: accountView(member), applications: items };
  }

  return {
    account,
    createAccount,
    workspace,
    link,
    unlink,
    incomeLink,
    hasLink,
    personForClerk,
    hasProgramLinks: (clerkId) => Boolean(personForClerk(clerkId)),
  };
}
