import { createHash, randomUUID } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { calculateSnapBenefit, calculationErrorKind } from '../calculation/calculateSnapBenefit.js';
import { findRuleSet } from '../calculation/snapRules.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { isValidIncomeDate } from '../income/incomeEvidence.js';
import { rulesInputHash } from '../rules/rulesEngine.js';
import { grossMonthlyIncomeLimitForSize } from '../rules/jurisdictionIncomeRules.js';
import { categoricalNetIncomeReview } from '../calculation/categoricalNetIncomeTest.js';

export function addDays(date, days) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function wholeNumber(value, name, low, high) {
  if (!Number.isInteger(value) || value < low || value > high) {
    const range = high === Number.MAX_SAFE_INTEGER ? `of ${low} or more` : `from ${low} to ${high}`;
    throw new AppError(400, 'invalid_value', `${name} must be a whole number ${range}.`);
  }
  return value;
}

function yesOrNo(value, name) {
  if (typeof value !== 'boolean') throw new AppError(400, 'invalid_value', `${name} must be true or false.`);
  return value;
}

function reasonText(value, name) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < 5 || text.length > 500) {
    throw new AppError(400, 'invalid_value', `${name} must be 5 to 500 characters.`);
  }
  return text;
}

const dollars = (n) => `$${n.toLocaleString('en-US')}`;

// Facts the calculator cannot work out exactly, such as a household whose income limit passes the safe integer
// range, are the caller's input error: a 400 with the calculator's reason. A rule file with no value for the
// household is a 409 policy gap. Any other error stays a server fault.
function calculate(facts, rules) {
  try {
    return calculateSnapBenefit(facts, rules);
  } catch (error) {
    const kind = calculationErrorKind(error);
    if (kind === 'input') throw new AppError(400, 'invalid_value', `These household facts cannot be calculated: ${error.message.replace(/\.$/, '')}.`);
    if (kind === 'policy') throw new AppError(409, 'snap_rules_incomplete', `The dated SNAP rules do not cover this household: ${error.message.replace(/\.$/, '')}.`);
    throw error;
  }
}

// jurisdictionCode: the agency's jurisdiction; every rule set lookup is limited to it. Null only for a sample agency with none.
export function createCaseService({ db, ruleSets, rulesEngine, jurisdictionIncomeRules = null, jurisdictionCode = null, clock = () => new Date() }) {
  const ruleSetFor = (date) => findRuleSet(ruleSets, 'SNAP', date, jurisdictionCode ?? undefined);
  const now = () => clock().toISOString();

  function loadCase(id) {
    const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(id);
    if (!row) throw new AppError(404, 'case_not_found', 'That case does not exist.');
    return row;
  }

  function loadIncome(caseId) {
    return db.prepare('SELECT * FROM income_records WHERE case_id = ?').get(caseId) ?? null;
  }

  function loadIncomeVerification(caseId) {
    const row = db.prepare(
      'SELECT * FROM income_verification_runs WHERE case_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
    ).get(caseId);
    if (!row) return null;
    return {
      id: row.id,
      program: row.program,
      sourceAdapterId: row.source_adapter_id,
      sourceRecordId: row.source_record_id,
      status: row.outcome,
      reasonCode: row.reason_code,
      ruleVersion: row.rule_version,
      consentId: row.consent_id,
      extractionStatus: row.extraction_status,
      evidence: JSON.parse(row.evidence_json),
      checks: JSON.parse(row.checks_json),
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      createdAt: row.created_at,
    };
  }

  function factsFor(caseRow, income) {
    return {
      householdSize: caseRow.household_size,
      hasElderlyOrDisabledMember: caseRow.has_elderly_or_disabled === 1,
      categoricallyEligible: caseRow.categorically_eligible === 1,
      earnedIncome: income.found_monthly,
      unearnedIncome: caseRow.unearned_income,
      dependentCare: caseRow.dependent_care,
      medicalExpenses: caseRow.medical_expenses,
      shelterCosts: caseRow.shelter_costs,
      initialMonth: true,
    };
  }

  // Refuses, before anything is saved, household facts the calculator cannot work out with this earned income.
  // A rule file gap does not block saving: the case page shows it as a calculation problem.
  function checkCalculable(caseRow, earnedIncome) {
    const rules = ruleSetFor(caseRow.applied_on);
    if (!rules) return;
    try {
      calculate(factsFor(caseRow, { found_monthly: earnedIncome }), rules);
    } catch (error) {
      if (!(error instanceof AppError && error.status === 409)) throw error;
    }
  }

  function calculationFor(caseRow, income) {
    if (!income || income.found_monthly === null) return { calculation: null, problem: null };
    const jurisdiction = jurisdictionIncomeRules?.forDate(caseRow.applied_on);
    if (jurisdictionIncomeRules && !jurisdiction) {
      return { calculation: null, problem: `No source-checked jurisdiction income table is loaded for ${caseRow.applied_on}. A shared federal table alone cannot establish this state's dated rules.` };
    }
    const rules = ruleSetFor(caseRow.applied_on);
    if (!rules) {
      return {
        calculation: null,
        problem: `No SNAP rules are loaded for an application filed on ${caseRow.applied_on}. Add a rule file for that date.`,
      };
    }
    const facts = factsFor(caseRow, income);
    let calculation;
    try {
      calculation = calculate(facts, rules);
    } catch (error) {
      // A row stored before this check (or written outside the routes) shows its problem instead of a server error.
      if (error instanceof AppError && error.status === 400) return { calculation: null, problem: `${error.message} Correct the household before calculating.` };
      if (error instanceof AppError) return { calculation: null, problem: `${error.message} Add the missing value to the rule file.` };
      throw error;
    }
    if (jurisdiction && !calculation.eligible && !facts.categoricallyEligible && !facts.hasElderlyOrDisabledMember) {
      const limit = grossMonthlyIncomeLimitForSize(jurisdiction, facts.householdSize);
      if (limit === null || facts.earnedIncome + facts.unearnedIncome <= limit) {
        return { calculation: null, problem: `Review categorical eligibility under ${jurisdiction.id} before a denial. ${limit === null ? 'No supported state income amount is loaded for this household size.' : `This household is within the published state gross-income limit of ${dollars(limit)}.`} Verify TANF-funded benefit/service authorization and disqualifications; income alone does not establish eligibility.` };
      }
    }
    const netReview = categoricalNetIncomeReview({ jurisdictionCode, date: caseRow.applied_on, facts, calculation, rules });
    if (netReview) return { calculation: null, problem: netReview.detail };
    return { calculation, problem: null };
  }

  function listCases() {
    return db
      .prepare('SELECT id, application_number, household_name, applied_on, due_on, status FROM cases ORDER BY due_on, id')
      .all()
      .map((row) => ({
        id: row.id,
        applicationNumber: row.application_number,
        householdName: row.household_name,
        appliedOn: row.applied_on,
        dueOn: row.due_on,
        status: row.status,
      }));
  }

  function getCase(id) {
    const caseRow = loadCase(id);
    const income = loadIncome(id);
    const incomeVerification = loadIncomeVerification(id);
    const { calculation, problem } = calculationFor(caseRow, income);
    const rulesEvaluation = rulesEngine.latest(id);
    if (rulesEvaluation) {
      const rules = ruleSetFor(caseRow.applied_on);
      let policyRevision = null;
      try { policyRevision = rulesEngine.getLlmDisclosure().policyRevision; } catch { /* Display remains available for repair. */ }
      rulesEvaluation.stale = !calculation || rulesEvaluation.inputHash !== rulesInputHash('snap', factsFor(caseRow, income), rules)
        || rulesEvaluation.policyRevision !== policyRevision;
    }
    const documents = db
      .prepare(`SELECT id, original_name, content_type, size_bytes, uploaded_at, retention_expires_at
        FROM documents WHERE case_id=? AND program='SNAP' AND access_blocked_at IS NULL AND retention_expires_at > ?
          AND NOT EXISTS (SELECT 1 FROM income_consents c WHERE c.id=documents.consent_id AND c.revoked_at IS NOT NULL)
        ORDER BY id`)
      .all(id, now())
      .map((row) => ({
        id: row.id,
        name: row.original_name,
        contentType: row.content_type,
        sizeBytes: row.size_bytes,
        uploadedAt: row.uploaded_at,
        retentionExpiresAt: row.retention_expires_at,
      }));
    const decisionRow = db
      .prepare('SELECT * FROM decisions WHERE case_id = ? AND reopened_at IS NULL ORDER BY id DESC LIMIT 1')
      .get(id);
    const escalationRow = db
      .prepare('SELECT * FROM escalations WHERE case_id = ? AND released_at IS NULL ORDER BY id DESC LIMIT 1')
      .get(id);
    const history = db
      .prepare("SELECT seq, at, actor, event, details_json FROM audit_log WHERE case_id = ? AND event != 'document.read' ORDER BY seq")
      .all(id)
      .map((row) => ({
        sequence: row.seq,
        at: row.at,
        actor: row.actor,
        event: row.event,
        summary: JSON.parse(row.details_json).summary ?? row.event,
      }));
    return {
      id: caseRow.id,
      applicationNumber: caseRow.application_number,
      householdName: caseRow.household_name,
      appliedOn: caseRow.applied_on,
      dueOn: caseRow.due_on,
      status: caseRow.status,
      reportedMonthlyIncome: caseRow.reported_monthly_income,
      household: {
        size: caseRow.household_size,
        hasElderlyOrDisabledMember: caseRow.has_elderly_or_disabled === 1,
        categoricallyEligible: caseRow.categorically_eligible === 1,
        unearnedIncome: caseRow.unearned_income,
        shelterCosts: caseRow.shelter_costs,
        dependentCare: caseRow.dependent_care,
        medicalExpenses: caseRow.medical_expenses,
      },
      income: income ? {
        source: income.source,
        employerName: income.employer_name,
        foundMonthly: income.found_monthly,
        submittedAt: income.submitted_at,
        confirmedBy: income.confirmed_by,
        confirmedAt: income.confirmed_at,
      } : null,
      incomeVerification,
      documents,
      calculation,
      jurisdictionIncomeContext: jurisdictionIncomeRules?.describe(caseRow.applied_on) ?? null,
      rulesEvaluation,
      calculationProblem: problem,
      decision: decisionRow ? {
        id: decisionRow.id,
        action: decisionRow.action,
        amount: decisionRow.amount,
        decidedBy: decisionRow.decided_by,
        decidedAt: decisionRow.decided_at,
        ruleSetId: decisionRow.rule_set_id,
        rulesRunId: decisionRow.rules_run_id,
      } : null,
      escalation: escalationRow ? { reason: escalationRow.reason, sentBy: escalationRow.sent_by, sentAt: escalationRow.sent_at } : null,
      history,
    };
  }

  function updateHousehold(id, body, actor) {
    return withTransaction(db, () => {
      const caseRow = loadCase(id);
      if (caseRow.status === 'decided') {
        throw new AppError(409, 'reopen_first', 'Reopen the case before changing the household.');
      }
      const next = {
        household_size: 'size' in body ? wholeNumber(body.size, 'Household size', 1, Number.MAX_SAFE_INTEGER) : caseRow.household_size,
        has_elderly_or_disabled:
          'hasElderlyOrDisabledMember' in body ? (yesOrNo(body.hasElderlyOrDisabledMember, 'Elderly or disabled member') ? 1 : 0) : caseRow.has_elderly_or_disabled,
        categorically_eligible:
          'categoricallyEligible' in body ? (yesOrNo(body.categoricallyEligible, 'Categorically eligible') ? 1 : 0) : caseRow.categorically_eligible,
        unearned_income: 'unearnedIncome' in body ? wholeNumber(body.unearnedIncome, 'Other monthly income', 0, Number.MAX_SAFE_INTEGER) : caseRow.unearned_income,
        shelter_costs: 'shelterCosts' in body ? wholeNumber(body.shelterCosts, 'Shelter costs', 0, Number.MAX_SAFE_INTEGER) : caseRow.shelter_costs,
        dependent_care: 'dependentCare' in body ? wholeNumber(body.dependentCare, 'Dependent care costs', 0, Number.MAX_SAFE_INTEGER) : caseRow.dependent_care,
        medical_expenses: 'medicalExpenses' in body ? wholeNumber(body.medicalExpenses, 'Medical costs', 0, Number.MAX_SAFE_INTEGER) : caseRow.medical_expenses,
      };
      const changed = Object.keys(next).filter((key) => next[key] !== caseRow[key]);
      if (changed.length === 0) return getCase(id);
      checkCalculable({ ...caseRow, ...next }, loadIncome(id)?.found_monthly ?? 0);
      db.prepare(
        `UPDATE cases SET household_size = ?, has_elderly_or_disabled = ?, categorically_eligible = ?, unearned_income = ?,
         shelter_costs = ?, dependent_care = ?, medical_expenses = ? WHERE id = ?`,
      ).run(
        next.household_size,
        next.has_elderly_or_disabled,
        next.categorically_eligible,
        next.unearned_income,
        next.shelter_costs,
        next.dependent_care,
        next.medical_expenses,
        id,
      );
      appendAudit(db, {
        actor,
        event: 'household.updated',
        caseId: id,
        at: now(),
        details: {
          summary: `Household facts changed: ${changed.join(', ')}`,
          before: Object.fromEntries(changed.map((key) => [key, caseRow[key]])),
          after: Object.fromEntries(changed.map((key) => [key, next[key]])),
        },
      });
      return getCase(id);
    });
  }

  async function confirmIncome(id, body, actor) {
    const initial = loadCase(id);
    const initialIncome = loadIncome(id);
    if (initial.status !== 'needs_confirmation' || !initialIncome) throw new AppError(409, 'nothing_to_confirm', 'This case has no income waiting for your confirmation.');
    if (!body || Object.keys(body).some((key) => !['amount', 'periodEnd', 'periodStart', 'evidenceAttested', 'resolutionNote'].includes(key))
      || body.evidenceAttested !== true) throw new AppError(400, 'evidence_attestation_required', 'Confirm that you reviewed the source evidence, and enter the monthly amount and income period.');
    const reviewedAmount = wholeNumber(body.amount, 'The amount on the pay statement', 0, Number.MAX_SAFE_INTEGER);
    checkCalculable(initial, reviewedAmount);
    const resolutionNote = body.resolutionNote ?? '';
    if (typeof resolutionNote !== 'string' || resolutionNote.length > 1000
      || (reviewedAmount !== initial.reported_monthly_income && resolutionNote.trim().length < 5)) {
      throw new AppError(409, 'discrepancy_resolution_required', 'Document how you resolved the difference from the applicant’s reported income.');
    }
    if (!isValidIncomeDate(body.periodStart) || !isValidIncomeDate(body.periodEnd) || body.periodStart > body.periodEnd) {
      throw new AppError(400, 'invalid_value', 'Enter valid start and end dates for the income period you reviewed.');
    }
    const initialVerification = loadIncomeVerification(id);
    const reviewedEvidence = {
      program: 'SNAP', sourceAdapterId: 'caseworker-document-review', sourceRecordId: `case-${id}-review-${randomUUID()}`,
      sourceEnvironment: 'human_review', monthlyPay: reviewedAmount, payFrequency: 'monthly',
      periodStart: body.periodStart, periodEnd: body.periodEnd, sourceVerified: true,
      normalizationMethod: 'caseworker-confirmed-monthly', normalizationCitation: null,
      documentIds: initialVerification?.evidence?.documentIds ?? [],
      aiActionId: initialVerification?.evidence?.aiActionId ?? null,
      priorExtraction: initialVerification?.evidence?.extraction ?? initialVerification?.evidence?.priorExtraction ?? null,
      reviewAttestation: { reviewedOriginal: true, resolutionNote: resolutionNote.trim(), actor,
        reportedMonthlyIncome: initial.reported_monthly_income, reviewedAt: now() },
    };
    const evaluation = await rulesEngine.evaluateIncome({
      caseId: id, actor, facts: { reportedMonthlyIncome: initial.reported_monthly_income, evidence: reviewedEvidence },
      policyDate: initial.applied_on,
    });
    return withTransaction(db, () => {
      const caseRow = loadCase(id);
      const income = loadIncome(id);
      if (caseRow.status !== 'needs_confirmation' || !income) {
        throw new AppError(409, 'nothing_to_confirm', 'This case has no income waiting for your confirmation.');
      }
      const amount = wholeNumber(body.amount, 'The amount on the pay statement', 0, Number.MAX_SAFE_INTEGER);
      checkCalculable(caseRow, amount);
      if (!isValidIncomeDate(body.periodStart) || !isValidIncomeDate(body.periodEnd)
        || body.periodStart > body.periodEnd) {
        throw new AppError(400, 'invalid_value', 'Enter valid start and end dates for the income period you reviewed.');
      }
      const confirmedAt = now();
      const priorVerification = loadIncomeVerification(id);
      if (income.id !== initialIncome.id || caseRow.reported_monthly_income !== initial.reported_monthly_income
        || priorVerification?.id !== initialVerification?.id) {
        throw new AppError(409, 'income_changed', 'Income evidence changed during review. Refresh and try again.');
      }
      db.prepare('UPDATE income_records SET found_monthly = ?, confirmed_by = ?, confirmed_at = ? WHERE id = ?').run(
        amount,
        actor,
        confirmedAt,
        income.id,
      );
      const evidence = { ...reviewedEvidence, rulesEvaluation: evaluation.rulesEvaluation };
      const verification = evaluation;
      const verificationId = randomUUID();
      db.prepare(
        `INSERT INTO income_verification_runs
         (id, case_id, program, source_adapter_id, source_record_id, outcome, reason_code, rule_version, consent_id, extraction_status, evidence_json, checks_json, reviewed_by, reviewed_at, created_at)
         VALUES (?, ?, 'SNAP', ?, ?, ?, ?, ?, ?, 'manual_review', ?, ?, ?, ?, ?)`,
      ).run(
        verificationId,
        id,
        evidence.sourceAdapterId,
        evidence.sourceRecordId,
        verification.status,
        verification.reasonCode,
        evaluation.ruleVersion,
        priorVerification?.consentId ?? null,
        JSON.stringify(evidence),
        JSON.stringify(verification.checks),
        actor,
        confirmedAt,
        confirmedAt,
      );
      db.prepare("UPDATE cases SET status = 'ready' WHERE id = ?").run(id);
      appendAudit(db, {
        actor,
        event: 'income.confirmed',
        caseId: id,
        at: confirmedAt,
        details: {
          summary: `Confirmed ${dollars(amount)} per month from the pay statement. The applicant reported ${dollars(caseRow.reported_monthly_income)}.`,
          source: income.source,
          amount,
          reported: caseRow.reported_monthly_income,
          verificationId,
          verificationStatus: verification.status,
          evidenceHash: createHash('sha256').update(JSON.stringify(evidence)).digest('hex'),
          checksHash: createHash('sha256').update(JSON.stringify(verification.checks)).digest('hex'),
          periodStart: body.periodStart,
          periodEnd: body.periodEnd,
        },
      });
      return getCase(id);
    });
  }

  async function evaluateRules(id, actor) {
    const row = loadCase(id);
    const income = loadIncome(id);
    const { calculation, problem } = calculationFor(row, income);
    if (!calculation) throw new AppError(409, 'case_not_ready', problem ?? 'Confirm the income before evaluating SNAP rules.');
    await rulesEngine.evaluateSnap({ caseId: id, actor, facts: factsFor(row, income),
      rules: ruleSetFor(row.applied_on), reference: calculation });
    return getCase(id);
  }

  function getIncomeAiAction(id, actionId) {
    loadCase(id);
    const row = db.prepare('SELECT * FROM ai_income_actions WHERE case_id = ? AND id = ?').get(id, actionId);
    if (!row) throw new AppError(404, 'income_action_not_found', 'That income extraction action does not exist.');
    return { ...row, inputManifest: JSON.parse(row.input_manifest_json), output: row.output_json ? JSON.parse(row.output_json) : null };
  }

  async function decide(id, body, actor) {
    const action = body.action;
    if (action !== 'approve' && action !== 'deny') throw new AppError(400, 'invalid_value', 'The action must be approve or deny.');
    const key = body.idempotencyKey;
    if (typeof key !== 'string' || key.length < 8 || key.length > 100) {
      throw new AppError(400, 'invalid_value', 'An idempotency key of 8 to 100 characters is required.');
    }
    const previous = db.prepare('SELECT id, case_id FROM decisions WHERE idempotency_key = ?').get(key);
    if (previous) {
      if (previous.case_id !== id) throw new AppError(409, 'key_reused', 'That idempotency key belongs to a different case.');
      return { replayed: true, case: getCase(id) };
    }
    const initial = loadCase(id);
    const initialIncome = loadIncome(id);
    if (initial.status !== 'ready' || !initialIncome || initialIncome.found_monthly === null) {
      throw new AppError(409, 'case_not_ready', 'The case is not ready for a decision.');
    }
    const evidenceReview = loadIncomeVerification(id);
    if (evidenceReview?.status === 'conflict'
      && (!evidenceReview.evidence.reviewAttestation?.reviewedOriginal
        || evidenceReview.evidence.reviewAttestation.resolutionNote?.trim().length < 5)) {
      throw new AppError(409, 'discrepancy_resolution_required', 'Resolve and document the income discrepancy before deciding.');
    }
    if (evidenceReview?.status === 'unknown' || (!evidenceReview && initial.is_synthetic !== 1)) {
      throw new AppError(409, 'income_evidence_unverified', 'Review the income evidence before deciding.');
    }
    const evaluated = await evaluateRules(id, actor);
    const evaluation = evaluated.rulesEvaluation;
    return withTransaction(db, () => {
      const replay = db.prepare('SELECT id, case_id FROM decisions WHERE idempotency_key = ?').get(key);
      if (replay) {
        if (replay.case_id !== id) throw new AppError(409, 'key_reused', 'That idempotency key belongs to a different case.');
        return { replayed: true, case: getCase(id) };
      }
      const caseRow = loadCase(id);
      const income = loadIncome(id);
      if (caseRow.status !== 'ready' || !income || income.found_monthly === null) {
        throw new AppError(409, 'case_not_ready', 'The case is not ready for a decision.');
      }
      const { calculation, problem } = calculationFor(caseRow, income);
      if (!calculation) throw new AppError(409, 'no_rules', problem);
      const currentRules = ruleSetFor(caseRow.applied_on);
      if (evaluation.status !== 'completed' || evaluation.inputHash !== rulesInputHash('snap', factsFor(caseRow, income), currentRules)
        || evaluation.policyRevision !== rulesEngine.getLlmDisclosure().policyRevision) {
        throw new AppError(409, 'rules_evaluation_stale', 'Facts or provider controls changed during evaluation. Review and retry.');
      }

      let amount = 0;
      if (action === 'approve') {
        if (!calculation.eligible) {
          throw new AppError(409, 'cannot_approve', `The rules give no benefit for this household. ${calculation.reason}`.trim(), {
            calculated: calculation.benefit,
          });
        }
        amount = wholeNumber(body.amount, 'The amount to approve', 0, Number.MAX_SAFE_INTEGER);
        if (amount !== calculation.benefit) {
          throw new AppError(
            409,
            'amount_mismatch',
            `The amount does not match the calculation. The rules give ${dollars(calculation.benefit)}. Update the case facts and re-evaluate, or send the case to a supervisor for review.`,
            { calculated: calculation.benefit },
          );
        }
      } else if (calculation.eligible) {
        throw new AppError(409, 'cannot_deny', `The rules give ${dollars(calculation.benefit)} for this household, so it cannot be denied.`, {
          calculated: calculation.benefit,
        });
      }

      const decidedAt = now();
      db.prepare(
        `INSERT INTO decisions (case_id, action, amount, rule_set_id, outcome, inputs_json, steps_json, decided_by, decided_at, idempotency_key, rules_run_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        action,
        amount,
        calculation.ruleSetId,
        calculation.outcome,
        JSON.stringify(factsFor(caseRow, income)),
        JSON.stringify(calculation.steps),
        actor,
        decidedAt,
        key,
        evaluation.id,
      );
      db.prepare("UPDATE cases SET status = 'decided' WHERE id = ?").run(id);
      appendAudit(db, {
        actor,
        event: action === 'approve' ? 'decision.approved' : 'decision.denied',
        caseId: id,
        at: decidedAt,
        details: {
          summary: action === 'approve' ? `Approved ${dollars(amount)} per month.` : `Denied. ${calculation.reason}`,
          ruleSetId: calculation.ruleSetId,
          rulesRunId: evaluation.id,
          llmStatus: evaluation.llmStatus,
          outcome: calculation.outcome,
          amount,
          inputs: factsFor(caseRow, income),
          steps: calculation.steps,
        },
      });
      return { replayed: false, case: getCase(id) };
    });
  }

  function escalate(id, body, actor) {
    return withTransaction(db, () => {
      const caseRow = loadCase(id);
      if (caseRow.status !== 'ready' && caseRow.status !== 'needs_confirmation') {
        throw new AppError(409, 'cannot_escalate', 'Only a case that is waiting on you can go to a supervisor.');
      }
      const reason = reasonText(body.reason, 'The reason');
      const sentAt = now();
      db.prepare('INSERT INTO escalations (case_id, previous_status, reason, sent_by, sent_at) VALUES (?, ?, ?, ?, ?)').run(
        id,
        caseRow.status,
        reason,
        actor,
        sentAt,
      );
      db.prepare("UPDATE cases SET status = 'with_supervisor' WHERE id = ?").run(id);
      appendAudit(db, { actor, event: 'case.escalated', caseId: id, at: sentAt, details: { summary: `Sent to a supervisor: ${reason}`, reason } });
      return getCase(id);
    });
  }

  function releaseEscalation(id, actor) {
    return withTransaction(db, () => {
      const caseRow = loadCase(id);
      const escalation = db.prepare('SELECT * FROM escalations WHERE case_id = ? AND released_at IS NULL ORDER BY id DESC LIMIT 1').get(id);
      if (caseRow.status !== 'with_supervisor' || !escalation) {
        throw new AppError(409, 'not_with_supervisor', 'This case is not with a supervisor.');
      }
      const releasedAt = now();
      db.prepare('UPDATE escalations SET released_by = ?, released_at = ? WHERE id = ?').run(actor, releasedAt, escalation.id);
      db.prepare('UPDATE cases SET status = ? WHERE id = ?').run(escalation.previous_status, id);
      appendAudit(db, { actor, event: 'case.returned', caseId: id, at: releasedAt, details: { summary: 'Returned from the supervisor.' } });
      return getCase(id);
    });
  }

  function reopen(id, body, actor) {
    return withTransaction(db, () => {
      const caseRow = loadCase(id);
      if (caseRow.status !== 'decided') throw new AppError(409, 'not_decided', 'Only a decided case can be reopened.');
      const reason = reasonText(body.reason, 'The reason');
      const reopenedAt = now();
      db.prepare(
        'UPDATE decisions SET reopened_at = ?, reopened_by = ?, reopen_reason = ? WHERE case_id = ? AND reopened_at IS NULL',
      ).run(reopenedAt, actor, reason, id);
      db.prepare("UPDATE cases SET status = 'ready' WHERE id = ?").run(id);
      appendAudit(db, { actor, event: 'decision.reopened', caseId: id, at: reopenedAt, details: { summary: `Reopened: ${reason}`, reason } });
      return getCase(id);
    });
  }

  return { listCases, getCase, getIncomeAiAction, updateHousehold, confirmIncome, evaluateRules, decide, escalate, releaseEscalation, reopen };
}
