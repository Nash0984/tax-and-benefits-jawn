import { appendAudit } from '../audit/auditLog.js';
import { addDays } from '../cases/caseService.js';
import { withTransaction } from '../database/openDatabase.js';

// Loads the sample cases into an empty database. Returns how many were added.
export function seedSampleCases(db, sampleCases, { processingDays = 30, clock = () => new Date() } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS n FROM cases').get().n;
  if (existing > 0) {
    // Only restore the explicit provenance of records originally created by this
    // seeder. Never infer that imported/client records are synthetic from a host.
    withTransaction(db, () => {
      for (const sample of sampleCases) {
        const row = db.prepare('SELECT id, is_synthetic, household_name FROM cases WHERE application_number = ?').get(sample.applicationNumber);
        if (!row || row.is_synthetic === 1 || row.household_name !== sample.householdName) continue;
        const original = db.prepare("SELECT 1 FROM audit_log WHERE case_id = ? AND actor = 'system' AND event = 'case.created' AND json_extract(details_json, '$.summary') = ?")
          .get(row.id, `Sample application ${sample.applicationNumber} loaded.`);
        if (!original) continue;
        db.prepare('UPDATE cases SET is_synthetic = 1 WHERE id = ?').run(row.id);
        appendAudit(db, { actor: 'system', event: 'case.synthetic_provenance_restored', caseId: row.id,
          at: clock().toISOString(), details: { summary: 'Original sample-fixture provenance restored; no client record was classified from its environment.' } });
      }
    });
    return 0;
  }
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
        details: { summary: `Sample application ${sample.applicationNumber} loaded.` },
      });
      if (sample.income) {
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
          confirmed ? 'employer record' : null,
          confirmed ? createdAt : null,
        );
        appendAudit(db, {
          actor: 'applicant',
          event: 'income.submitted',
          caseId,
          at: createdAt,
          details: { summary: `Sample income loaded from a ${sample.income.source === 'employer_record' ? 'employer record' : 'pay statement'}.` },
        });
      }
    }
    return sampleCases.length;
  });
}
