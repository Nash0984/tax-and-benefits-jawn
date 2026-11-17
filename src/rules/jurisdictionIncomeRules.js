import { createHash } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { AppError } from '../errors.js';
import { STATE_CODES } from '../eligibility/agencyProfile.js';
import { isValidIncomeDate } from '../income/incomeEvidence.js';
import { canonicalJson } from '../partners/canonicalJson.js';
import { withTransaction } from '../database/openDatabase.js';

export function validateJurisdictionIncomeSources(pack) {
  const invalid = () => { throw new TypeError('Invalid dated jurisdiction income source package.'); };
  if (!pack || pack.program !== 'SNAP' || !isValidIncomeDate(pack.reviewedOn)
    || typeof pack.scope !== 'string' || !Array.isArray(pack.snapshots) || !pack.snapshots.length
    || !Array.isArray(pack.federalSources) || !pack.federalSources.length) invalid();
  const ids = new Set();
  const periods = new Map();
  const checkSource = (source) => {
    if (!source || typeof source.title !== 'string' || !source.title.trim() || source.title.length > 300) invalid();
    let url;
    try { url = new URL(source.url); } catch { invalid(); }
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.gov') || url.username || url.password) invalid();
  };
  pack.federalSources.forEach(checkSource);
  for (const rule of pack.snapshots) {
    if (!rule || typeof rule.id !== 'string' || !/^[a-z0-9-]{3,100}$/.test(rule.id) || ids.has(rule.id)
      || !STATE_CODES.has(rule.stateCode) || !isValidIncomeDate(rule.effectiveFrom)
      || (rule.effectiveTo !== null && !isValidIncomeDate(rule.effectiveTo))
      || rule.effectiveFrom > (rule.effectiveTo ?? pack.reviewedOn)
      || !Array.isArray(rule.grossMonthlyBySize) || rule.grossMonthlyBySize.length !== 8
      || rule.grossMonthlyBySize.some((amount, index, values) => !Number.isInteger(amount)
        || amount < 1 || amount > 1000000 || (index > 0 && amount < values[index - 1]))
      || typeof rule.notes !== 'string' || !Array.isArray(rule.sources) || !rule.sources.length) invalid();
    rule.sources.forEach(checkSource);
    const prior = periods.get(rule.stateCode) ?? [];
    const end = rule.effectiveTo ?? pack.reviewedOn;
    if (prior.some((period) => rule.effectiveFrom <= period.to && period.from <= end)) invalid();
    prior.push({ from: rule.effectiveFrom, to: end });
    periods.set(rule.stateCode, prior);
    ids.add(rule.id);
  }
  return pack;
}

/** Public policy data, isolated with its agency; no applicant or contact data is stored here. */
export function createJurisdictionIncomeRules({ db, agencyId, stateCode, sourcePack, clock = () => new Date() }) {
  validateJurisdictionIncomeSources(sourcePack);
  const snapshots = sourcePack.snapshots.filter((rule) => rule.stateCode === stateCode);
  if (!snapshots.length) throw new TypeError(`No jurisdiction income sources are configured for ${stateCode}.`);
  db.exec(`CREATE TABLE IF NOT EXISTS jurisdiction_income_sources (
    agency_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, snapshot_hash TEXT NOT NULL,
    snapshot_json TEXT NOT NULL, loaded_at TEXT NOT NULL,
    PRIMARY KEY (agency_id, snapshot_id)
  )`);
  withTransaction(db, () => { for (const snapshot of snapshots) {
    const record = { ...snapshot, reviewedOn: sourcePack.reviewedOn, scope: sourcePack.scope, federalSources: sourcePack.federalSources };
    const json = canonicalJson(record);
    const hash = createHash('sha256').update(json).digest('hex');
    const prior = db.prepare('SELECT snapshot_hash FROM jurisdiction_income_sources WHERE agency_id=? AND snapshot_id=?').get(agencyId, snapshot.id);
    if (prior && prior.snapshot_hash !== hash) throw new TypeError('A loaded jurisdiction source version cannot be silently replaced; use a new version ID.');
    if (!prior) {
      db.prepare('INSERT INTO jurisdiction_income_sources VALUES (?, ?, ?, ?, ?)').run(agencyId, snapshot.id, hash, json, clock().toISOString());
      appendAudit(db, { actor: 'system', event: 'jurisdiction.income_sources_loaded', at: clock().toISOString(),
        details: { agencyId, stateCode, snapshotId: snapshot.id, snapshotHash: hash, sourceCheckedDemoOnly: true } });
    }
  } });
  function forDate(date) {
    if (!isValidIncomeDate(date)) throw new AppError(400, 'invalid_date', 'Choose a valid application date in YYYY-MM-DD format.');
    // Restrict selection to this deployment's explicit source versions, not arbitrary old database rows.
    const rule = snapshots.find((entry) => entry.effectiveFrom <= date && date <= (entry.effectiveTo ?? sourcePack.reviewedOn));
    if (!rule) return null;
    const row = db.prepare('SELECT snapshot_json, snapshot_hash FROM jurisdiction_income_sources WHERE agency_id=? AND snapshot_id=?').get(agencyId, rule.id);
    if (!row) throw new AppError(503, 'jurisdiction_sources_unavailable', 'The jurisdiction source record needs repair.');
    if (createHash('sha256').update(row.snapshot_json).digest('hex') !== row.snapshot_hash) {
      throw new AppError(503, 'jurisdiction_sources_unavailable', 'The jurisdiction source record failed its integrity check.');
    }
    return { ...JSON.parse(row.snapshot_json), snapshotHash: row.snapshot_hash };
  }
  function describe(date) {
    const snapshot = forDate(date);
    return {
      stateCode, program: 'SNAP', applicationDate: date, status: snapshot ? 'source_matched' : 'dated_source_missing',
      scope: sourcePack.scope, legalApproval: false, completeEligibilityCoverage: false, snapshot,
      limitations: [
        'An income threshold alone does not establish categorical eligibility or entitlement.',
        'TANF-funded benefit/service authorization and disqualifications require agency review.',
        'Work rules, immigration, student status, utility allowances, state supplements, and other non-income rules are not decided by this screen.',
        'The shared federal calculation is a financial demonstration, not a complete state eligibility determination.',
      ],
    };
  }
  function screen(input) {
    const keys = ['applicationDate', 'householdSize', 'grossMonthlyIncome', 'serviceAuthorized', 'exceptionsCleared'];
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).length !== keys.length || Object.keys(input).some((key) => !keys.includes(key))
      || !Number.isInteger(input.householdSize) || input.householdSize < 1 || input.householdSize > 8
      || !Number.isInteger(input.grossMonthlyIncome) || input.grossMonthlyIncome < 0 || input.grossMonthlyIncome > 1000000
      || typeof input.serviceAuthorized !== 'boolean' || typeof input.exceptionsCleared !== 'boolean') {
      throw new AppError(400, 'invalid_income_screen', 'Use a household size from 1 to 8, whole-dollar income, an application date, and explicit review flags.');
    }
    const context = describe(input.applicationDate);
    if (!context.snapshot) return { ...context, incomeLimit: null, incomeWithinPublishedLimit: null, categoricalEligibilityEstablished: false };
    const incomeLimit = context.snapshot.grossMonthlyBySize[input.householdSize - 1];
    return { ...context, incomeLimit, incomeWithinPublishedLimit: input.grossMonthlyIncome <= incomeLimit,
      reviewFlagsSatisfied: input.serviceAuthorized && input.exceptionsCleared,
      categoricalEligibilityEstablished: false,
      nextStep: 'This is a development financial screen. An authorized reviewer must establish categorical eligibility and all other eligibility factors; an over-limit result is not a SNAP denial.' };
  }
  return Object.freeze({ forDate, describe, screen });
}
