-- Ordered migration adding foreign-key, audit, and case-insensitive lookup indexes.
CREATE INDEX IF NOT EXISTS platform_owner_accounts_created_by
  ON platform_owner_accounts(created_by);

CREATE INDEX IF NOT EXISTS platform_contact_provider_selection_updated_by
  ON platform_contact_provider_selection(updated_by);

CREATE INDEX IF NOT EXISTS audit_log_event_seq
  ON audit_log(event, seq DESC);

CREATE INDEX IF NOT EXISTS audit_log_actor_seq
  ON audit_log(actor, seq DESC);

CREATE INDEX IF NOT EXISTS platform_authority_record_program_upper
  ON platform_authority_record(upper(program), upper(jurisdiction));

CREATE INDEX IF NOT EXISTS verified_program_reference_scope_upper
  ON verified_program_references(upper(program), upper(parameter), upper(layer), upper(jurisdiction));

CREATE INDEX IF NOT EXISTS platform_agency_program_relationships_scope_upper
  ON platform_agency_program_relationships(status, upper(program_code), upper(jurisdiction_code));
