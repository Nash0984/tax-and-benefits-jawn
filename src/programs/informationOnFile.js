import { AppError } from '../errors.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { residentFactName } from '../../public/residentFactWords.js';

// What one program case already holds, so staff see it before they ask a household for papers.
// Only this case is read. Using another program's records needs the agency's own authorization, so
// nothing here looks past the case_id.
//
// 42 CFR 435.952(c): no more information may be required unless what the agency can get does not settle it.
// 7 CFR 273.2(f)(8)(i): unchanged information is not verified again at recertification unless it is
// incomplete, inaccurate, inconsistent or outdated. Those four words are the reasons staff may give here.
export const REASONS_TO_ASK_AGAIN = Object.freeze(['incomplete', 'inaccurate', 'inconsistent', 'outdated']);
const SENT_REPORT_STATUSES = ['submitted', 'in_review', 'needs_information', 'processed', 'closed'];
const ACRONYMS = new Map(['magi', 'agi', 'snap', 'tanf', 'ssi', 'chip', 'eitc', 'wic', 'fdpir', 'smi', 'fpl', 'tafdc', 'tca']
  .map((word) => [word, word.toUpperCase()]));

// Amounts stored in cents are shown in dollars, so the unit leaves the label.
const inCents = ({ name, label, type }) => type === 'Int' && (/cents$/i.test(name) || /\bcents\b/i.test(label ?? ''));
export function factLabel({ name, label }) {
  if (label) return label.replace(/ \(cents\)| in cents\b/i, '');
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/[_.-]+/g, ' ').trim().split(/\s+/)
    .map((word) => ACRONYMS.get(word.toLowerCase()) ?? word.toLowerCase())
    .filter((word, index, all) => !(word === 'cents' && index === all.length - 1 && index > 0));
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Some source packages list a program's own figures, or a finding the agency reaches, beside the household's facts.
// Nobody would ask a household for those, so they stay out of the list.
const PROGRAM_FIGURE = /fpl|limit(_?cents)?$|threshold|phaseout|(max|min)pct$|bps$/i;
const AGENCY_FINDINGS = new Set(['ami100PctCents', 'areaWaiverActive', 'chipEligible', 'computedEitcCents',
  'conflictingOrStaleFactsPresent', 'discrepancyCents', 'discrepancyPct', 'docCompletenessVerified', 'documentAgeDays',
  'eitc_childless_eligible', 'expeditedServiceGranted', 'federalBenefitRate', 'federaleitcmaximumcreditcents',
  'grossIncomeBelowExpedited', 'homesteadExemptionCents', 'incomeDiscrepancyPercent', 'liquidResourcesBelowExpedited',
  'marketplaceEligible', 'medicaidWorkRequirementEnabled', 'meetsAbawdDefinition', 'nslpFreeEligible', 'nslpReducedEligible',
  'ohSnapAssetTestApplies', 'reliableAgencyInformationAvailable', 'requiredFactorsVerifiedSufficient', 'suaInternetFeeIncluded',
  'unsupportedPathwayCriteriaPresent', 'wicIncomeEligible', 'wic_adjunct_eligible', 'wic_adjunct_ok', 'wic_income_test_passed']);
export const isHouseholdFact = ({ name, role }) => role !== 'policy_parameter' && !PROGRAM_FIGURE.test(name) && !AGENCY_FINDINGS.has(name);

const sourceForActor = (actor) => String(actor).startsWith('person:') ? 'applicant' : 'staff';

/** Keeps who recorded each fact and when. A fact saved again with the same value keeps its first source and date. */
export function recordFactHistory(db, { agencyId, caseId, before = {}, after = {}, actor, at, source = sourceForActor(actor),
  evidenceId = null, restated = [], exclude = {} }) {
  const insert = db.prepare(`INSERT INTO program_case_fact_history
    (case_id,agency_id,fact_name,value_json,source,evidence_id,recorded_at) VALUES(?,?,?,?,?,?,?)`);
  const stated = new Set(restated);
  for (const [name, value] of Object.entries(after)) {
    if (Object.hasOwn(exclude, name)) continue;
    if (!stated.has(name) && Object.hasOwn(before, name) && before[name] === value) continue;
    insert.run(caseId, agencyId, name, JSON.stringify(value), source, evidenceId, at);
  }
}

function latestHistory(db, agencyId, caseId) {
  return new Map(db.prepare(`SELECT fact_name,value_json,source,evidence_id,recorded_at FROM program_case_fact_history
    WHERE agency_id=? AND case_id=? ORDER BY sequence`).all(agencyId, caseId)
    .map((item) => [item.fact_name, { value: JSON.parse(item.value_json), source: item.source,
      evidenceId: item.evidence_id, recordedAt: item.recorded_at }]));
}

const evidenceSource = (item) => item.sourceType === 'community_partner'
  ? { source: 'community_partner', sourceName: item.partnerName ?? null }
  : { source: 'applicant_evidence', sourceName: item.record.sourceDescription ?? null };

// Every record in this case that states a value for one fact, besides the value the case uses now.
function statedValues({ name, evidence, reports }) {
  const approved = evidence.filter((item) => item.status === 'approved' && Object.hasOwn(item.record.assertions ?? {}, name))
    .map((item) => ({ ...evidenceSource(item), value: item.record.assertions[name], date: item.record.observedOn, verified: true }));
  const renewals = reports.flatMap((report) => [
    ...(Object.hasOwn(report.facts, name)
      ? [{ source: report.eventType, sourceName: null, value: report.facts[name], date: report.sentAt.slice(0, 10), verified: false }] : []),
    ...(report.provenance ?? []).filter((item) => item.factName === name && item.value !== null)
      .map((item) => ({ source: 'renewal_review', sourceName: item.sourceName, value: item.value, date: item.observedOn,
        verified: item.verificationStatus === 'verified' && item.reliable === true })),
  ]);
  return [...approved, ...renewals].sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
}

function factOnFile({ definition, facts, history, evidence, reports, filing }) {
  const { name } = definition;
  const base = { name, label: factLabel(definition), type: definition.type, ...(inCents(definition) ? { inCents: true } : {}),
    ...(definition.choices ? { choices: definition.choices } : {}) };
  const pending = evidence.filter((item) => item.status === 'pending' && Object.hasOwn(item.record.assertions ?? {}, name))
    .map((item) => ({ ...evidenceSource(item), value: item.record.assertions[name], date: item.record.observedOn }));
  const stated = statedValues({ name, evidence, reports });
  const value = facts[name];
  const unresolved = value === undefined || value === null || value === ''
    || definition.choices && definition.defaultValue !== undefined && value === definition.defaultValue;
  if (unresolved) {
    return { ...base, status: 'missing', ...(pending.length ? { pending } : {}), ...(stated.length ? { otherRecords: stated } : {}) };
  }
  const proof = stated.find((item) => item.verified && item.value === value);
  const saved = history.get(name);
  const current = saved && saved.value === value ? saved : null;
  const filed = !current && filing && filing.facts?.[name] === value ? filing : null;
  const staffVerified = current?.source === 'staff' && definition.role === 'staff_verified_input';
  const origin = proof ? { source: proof.source, sourceName: proof.sourceName, date: proof.date }
    : current ? { source: current.source === 'case_evidence' ? 'applicant_evidence' : current.source, sourceName: null,
      date: current.recordedAt.slice(0, 10) }
      : filed ? { source: 'applicant', sourceName: null, date: filed.filedAt.slice(0, 10) }
        : { source: 'not_recorded', sourceName: null, date: null };
  const others = stated.filter((item) => item.value !== value);
  return { ...base, value, status: proof || staffVerified ? 'verified' : 'reported', ...origin,
    ...(pending.length ? { pending } : {}), ...(others.length ? { otherRecords: others } : {}) };
}

export function informationOnFile(db, { agencyId, row, packageValue, parameters = {}, evidence, at }) {
  const facts = JSON.parse(row.facts_json);
  const definitions = (packageValue?.requiredFacts ?? [])
    .filter((item) => isHouseholdFact(item) && !Object.hasOwn(parameters, item.name));
  const partnerNames = new Map(db.prepare(`SELECT DISTINCT p.id,p.name FROM partners p
    JOIN program_case_evidence e ON e.partner_id=p.id WHERE e.agency_id=? AND e.case_id=?`).all(agencyId, row.id)
    .map((item) => [item.id, item.name]));
  const named = evidence.map((item) => ({ ...item, partnerName: partnerNames.get(item.partnerId) }));
  const reports = db.prepare(`SELECT id,event_type,status,facts_json,ex_parte_json,submitted_snapshot_json,updated_at
    FROM program_case_lifecycle_events WHERE agency_id=? AND case_id=?
    AND status IN (${SENT_REPORT_STATUSES.map(() => '?').join(',')}) ORDER BY created_at DESC,id`)
    .all(agencyId, row.id, ...SENT_REPORT_STATUSES).map((item) => {
      // A returned report can be edited again before it is sent back, so read what was sent.
      const sent = item.submitted_snapshot_json ? JSON.parse(item.submitted_snapshot_json) : null;
      return { eventType: item.event_type, facts: sent?.facts ?? {}, sentAt: sent?.updatedAt ?? item.updated_at,
        provenance: item.ex_parte_json ? JSON.parse(item.ex_parte_json).factProvenance : null };
    });
  const filed = db.prepare(`SELECT snapshot_json,filed_at FROM program_case_filings
    WHERE agency_id=? AND case_id=? ORDER BY rowid DESC LIMIT 1`).get(agencyId, row.id);
  const filing = filed ? { facts: JSON.parse(filed.snapshot_json).facts, filedAt: filed.filed_at } : null;
  const history = latestHistory(db, agencyId, row.id);
  const files = db.prepare(`SELECT id,evidence_type AS type,status,created_at AS receivedAt FROM program_case_lifecycle_evidence
    WHERE agency_id=? AND case_id=? AND status IN ('pending','accepted') ORDER BY created_at DESC,id`).all(agencyId, row.id);
  const items = definitions.map((definition) => factOnFile({ definition, facts, history, evidence: named, reports, filing }));
  const count = (status) => items.filter((item) => item.status === status).length;
  return { asOf: at.slice(0, 10), facts: items, files,
    counts: { verified: count('verified'), reported: count('reported'), missing: count('missing'),
      waiting: items.filter((item) => item.pending).length } };
}

const invalid = (message) => { throw new AppError(400, 'invalid_information_request', message); };

/** Turns the facts staff picked into request lines. Asking a household again for a verified fact needs a reason. */
export function requestedFacts(selected, onFile, responsibleParty) {
  if (selected === undefined) return [];
  if (!Array.isArray(selected) || selected.length > 20) invalid('Choose up to 20 facts to ask about.');
  const known = new Map(onFile.facts.map((item) => [item.name, item]));
  const seen = new Set();
  return selected.map((choice) => {
    if (!choice || typeof choice !== 'object' || Array.isArray(choice)
      || Object.keys(choice).some((key) => !['name', 'reason'].includes(key))
      || !known.has(choice.name) || seen.has(choice.name)) invalid('Choose facts that this program case uses, each one once.');
    seen.add(choice.name);
    const fact = known.get(choice.name);
    const reason = choice.reason ?? null;
    if (reason !== null && !REASONS_TO_ASK_AGAIN.includes(reason)) {
      invalid('Say whether what is on file is incomplete, inaccurate, inconsistent or outdated.');
    }
    if (responsibleParty === 'applicant' && fact.status === 'verified' && reason === null) {
      throw new AppError(409, 'program_information_on_file',
        `${fact.label} is already on file and verified. To ask again, say whether it is incomplete, inaccurate, inconsistent or outdated.`);
    }
    const label = responsibleParty === 'applicant' ? residentFactName(fact) : fact.label;
    return { name: fact.name, reason, item: reason ? `${label}. What we have on file is ${reason}.` : label };
  });
}

/** What staff could see when they asked. Values stay in the case; a fingerprint shows whether one changed later. */
export function onFileRecord(onFile, asked) {
  return { asOf: onFile.asOf, counts: onFile.counts, asked: asked.map(({ name, reason }) => ({ name, reason })),
    facts: onFile.facts.map((item) => ({ name: item.name, status: item.status, source: item.source ?? null, date: item.date ?? null,
      ...(item.value === undefined ? {} : { valueHash: evidenceHash(item.value) }) })) };
}
