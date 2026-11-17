import { readFileSync } from 'node:fs';
import { appendAudit } from '../audit/auditLog.js';
import { createProgramCaseStore } from '../programs/programCaseStore.js';
import { createPortfolioPolicyService } from '../rules/portfolioPolicyService.js';
import { loadPortfolioCatalog } from '../rules/portfolioCatalog.js';
import { assertDevelopmentProvisioning } from './developmentAccounts.js';

const OWNERS = Object.freeze({
  information: 'development-browser-information-journey-v1',
  notice: 'development-browser-notice-journey-v1',
});
const configuration = (name) => JSON.parse(readFileSync(new URL(`../../config/${name}.json`, import.meta.url), 'utf8'));

// This is a private Shell/browser-runner operation, never an HTTP capability.
// No supplied case ID is accepted and no existing case can be adopted.
export function acquireDevelopmentBrowserCase({ db, agencyId, purpose = 'information', clock = () => new Date() }) {
  assertDevelopmentProvisioning();
  const owner = OWNERS[purpose];
  if (!owner) throw new Error('Choose a registered synthetic browser journey.');
  const actor = `synthetic-browser:${owner}`;
  const profile = configuration('iee-agency-profiles').profiles.find((item) => item.agencyId === agencyId);
  if (profile?.environment !== 'synthetic'
    || !configuration('agency-runtime').agencies.some((item) => item.agencyId === agencyId)) {
    throw new Error('Choose a configured synthetic development agency.');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS development_browser_cases (
    agency_id TEXT NOT NULL, owner TEXT NOT NULL, case_id TEXT NOT NULL UNIQUE REFERENCES program_cases(id),
    package_hash TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY(agency_id,owner)
  )`);
  const catalog = loadPortfolioCatalog();
  const pkg = catalog.list().find((item) => item.programCode === `${profile.stateCode.toLowerCase()}_medicaid`
    && item.current && !item.scopeIssue && !item.executionIssue);
  if (!pkg) throw new Error('No current Medicaid source package matches this synthetic agency.');
  const policies = createPortfolioPolicyService({ db, agencyId, catalog, clock });
  const store = createProgramCaseStore({
    db, agencyId, catalog, clock, policies, providerRevision: () => 1,
    onCreated(row) {
      db.prepare(`INSERT INTO development_browser_cases
        (agency_id,owner,case_id,package_hash,created_at) VALUES(?,?,?,?,?)`)
        .run(agencyId, owner, row.id, row.package_hash, row.created_at);
      appendAudit(db, { actor, event: 'development.browser_case_registered', at: row.created_at,
        details: { agencyId, owner, caseId: row.id, packageHash: row.package_hash } });
    },
  });
  const registered = db.prepare('SELECT * FROM development_browser_cases WHERE agency_id=? AND owner=?').get(agencyId, owner);
  if (registered) {
    const row = store.find(registered.case_id);
    const proof = db.prepare(`SELECT details_json FROM audit_log
      WHERE actor=? AND event='development.browser_case_registered'
        AND json_extract(details_json,'$.caseId')=?`).all(actor, row.id)
      .some(({ details_json: json }) => {
        const details = JSON.parse(json);
        return details.agencyId === agencyId && details.owner === owner && details.packageHash === row.package_hash;
      });
    if (!proof || registered.package_hash !== row.package_hash || row.package_hash !== pkg.hash
      || row.package_id !== pkg.id || row.policy_date !== '2026-11-17') {
      throw new Error('Registered browser case provenance or source changed; refusing adoption, reset or replacement.');
    }
    return { id: row.id };
  }
  if (db.prepare(`SELECT 1 FROM audit_log WHERE actor=? AND event='development.browser_case_registered'
    AND json_extract(details_json,'$.agencyId')=? LIMIT 1`).get(actor, agencyId)) {
    throw new Error('Browser ownership registry is missing; refusing to create a replacement for retained records.');
  }
  // Creation, registration and their audit entries commit together. Competing
  // first acquisitions cannot create an unregistered case (unique owner key).
  return { id: store.create({ packageId: pkg.id, policyDate: '2026-11-17' }, actor).id };
}
