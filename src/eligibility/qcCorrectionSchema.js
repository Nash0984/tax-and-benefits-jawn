export const QC_CORRECTION_SCHEMA = `
CREATE TABLE IF NOT EXISTS qc_eligibility_sources (
  agency_id TEXT NOT NULL,
  source_system TEXT NOT NULL,
  source_agency TEXT NOT NULL,
  service_alias TEXT NOT NULL,
  PRIMARY KEY(agency_id,source_system)
);
CREATE TABLE IF NOT EXISTS qc_eligibility_supervisors (
  staff_id INTEGER PRIMARY KEY REFERENCES staff_users(id)
);
CREATE TABLE IF NOT EXISTS qc_eligibility_release_operators (
  staff_id INTEGER PRIMARY KEY REFERENCES staff_users(id)
);
CREATE TABLE IF NOT EXISTS qc_eligibility_connection_preferences (
  agency_id TEXT PRIMARY KEY,
  display_label TEXT NOT NULL,
  paused INTEGER NOT NULL CHECK (paused IN (0,1)),
  version INTEGER NOT NULL CHECK (version > 0)
);
CREATE TABLE IF NOT EXISTS qc_eligibility_findings (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  source_system TEXT NOT NULL,
  source_agency TEXT NOT NULL,
  source_case_id TEXT NOT NULL,
  round INTEGER NOT NULL CHECK(round>0),
  finding_json TEXT NOT NULL,
  finding_hash TEXT NOT NULL,
  UNIQUE(agency_id,source_system,source_agency,source_case_id,round)
);
CREATE TRIGGER IF NOT EXISTS qc_eligibility_findings_no_update
  BEFORE UPDATE ON qc_eligibility_findings BEGIN SELECT RAISE(ABORT,'Frozen QC finding cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS qc_eligibility_findings_no_delete
  BEFORE DELETE ON qc_eligibility_findings BEGIN SELECT RAISE(ABORT,'Frozen QC finding cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS qc_eligibility_findings_no_replace
  BEFORE INSERT ON qc_eligibility_findings WHEN EXISTS (
    SELECT 1 FROM qc_eligibility_findings WHERE id=NEW.id OR (agency_id=NEW.agency_id AND source_system=NEW.source_system
      AND source_agency=NEW.source_agency AND source_case_id=NEW.source_case_id AND round=NEW.round)
  ) BEGIN SELECT RAISE(ABORT,'Frozen QC finding cannot be replaced'); END;
CREATE TABLE IF NOT EXISTS qc_eligibility_case_links (
  id TEXT PRIMARY KEY REFERENCES qc_eligibility_findings(id),
  agency_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  sample_month TEXT NOT NULL,
  UNIQUE(agency_id,case_id,sample_month)
);
INSERT INTO qc_eligibility_case_links (id,agency_id,case_id,sample_month)
  SELECT id,agency_id,case_id,json_extract(finding_json,'$.sampleMonth')
  FROM qc_eligibility_findings WHERE true ON CONFLICT(id) DO NOTHING;
DROP INDEX IF EXISTS qc_eligibility_findings_case_sample;
DROP TRIGGER IF EXISTS qc_eligibility_findings_no_replace_sample;
CREATE TABLE IF NOT EXISTS qc_eligibility_corrections (
  id TEXT PRIMARY KEY REFERENCES qc_eligibility_findings(id),
  supervisor_id INTEGER NOT NULL REFERENCES staff_users(id),
  assignee_id INTEGER REFERENCES staff_users(id),
  status TEXT NOT NULL CHECK(status IN ('ready','assigned','accepted','evidence_submitted','returned','confirmed')),
  version INTEGER NOT NULL CHECK(version>0),
  evidence_json TEXT,
  updated_at TEXT NOT NULL,
  CHECK(assignee_id IS NULL OR assignee_id<>supervisor_id),
  CHECK((status='ready')=(assignee_id IS NULL)),
  CHECK((status IN ('evidence_submitted','confirmed'))=(evidence_json IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS qc_eligibility_corrections_supervisor ON qc_eligibility_corrections(supervisor_id);
CREATE INDEX IF NOT EXISTS qc_eligibility_corrections_assignee ON qc_eligibility_corrections(assignee_id);
CREATE TABLE IF NOT EXISTS qc_eligibility_correction_events (
  correction_id TEXT NOT NULL REFERENCES qc_eligibility_corrections(id),
  version INTEGER NOT NULL,
  action TEXT NOT NULL,
  actor_id INTEGER REFERENCES staff_users(id),
  at TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  PRIMARY KEY(correction_id,version)
);
CREATE TRIGGER IF NOT EXISTS qc_eligibility_events_no_update
  BEFORE UPDATE ON qc_eligibility_correction_events BEGIN SELECT RAISE(ABORT,'QC correction history cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS qc_eligibility_events_no_delete
  BEFORE DELETE ON qc_eligibility_correction_events BEGIN SELECT RAISE(ABORT,'QC correction history cannot be deleted'); END;
`;
