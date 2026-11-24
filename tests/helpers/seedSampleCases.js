import { appendAudit } from '../../src/audit/auditLog.js';
import { addDays } from '../../src/cases/caseService.js';
import { withTransaction } from '../../src/database/openDatabase.js';

export function seedSampleCases(db, sampleCases, { processingDays = 30, clock = () => new Date() } = {}) {
  if (db.prepare('SELECT COUNT(*) AS n FROM cases').get().n > 0) return 0;

  return withTransaction(db, () => {
    for (const sample of sampleCases) {
      const createdAt = clock().toISOString();
      const status = !sample.income ? 'awaiting_applicant' : sample.income.foundMonthly === null ? 'needs_confirmation' : 'ready';
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO cases (application_number, household_name, applied_on, due_on, household_size, shelter_costs,
              reported_monthly_income, status, created_at, is_synthetic)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        )
        .run(
          sample.applicationNumber,
          sample.householdName,
          sample.appliedOn,
          addDays(sample.appliedOn, processingDays),
          sample.householdSize,
          sample.shelterCosts ?? 0,
          sample.reportedMonthlyIncome,
          status,
          createdAt,
        );
      const caseId = Number(lastInsertRowid);
      appendAudit(db, {
        actor: 'system',
        event: 'case.created',
        caseId,
        at: createdAt,
        details: { summary: `Test application ${sample.applicationNumber} loaded.` },
      });
      if (!sample.income) continue;
      const confirmed = sample.income.foundMonthly !== null;
      db.prepare(
        `INSERT INTO income_records (case_id, source, employer_name, found_monthly, submitted_at, confirmed_by, confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        caseId,
        sample.income.source,
        sample.income.employerName ?? null,
        sample.income.foundMonthly,
        createdAt,
        confirmed ? 'test employer record' : null,
        confirmed ? createdAt : null,
      );
      appendAudit(db, {
        actor: 'applicant',
        event: 'income.submitted',
        caseId,
        at: createdAt,
        details: { summary: `Test income loaded from a ${sample.income.source === 'employer_record' ? 'record' : 'document'}.` },
      });
    }
    return sampleCases.length;
  });
}
