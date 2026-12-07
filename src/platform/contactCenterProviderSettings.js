import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { CONTACT_CENTER_CHANNEL_IDS, CONTACT_CENTER_PROVIDERS } from '../messaging/contactCenterProviderCatalog.js';

const fail = (status, code, message) => { throw new AppError(status, code, message); };

export function createContactCenterProviderSettings({ db, requireOwner, clock = () => new Date() }) {
  db.exec(`CREATE TABLE IF NOT EXISTS platform_contact_provider_selection (
    channel_id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL REFERENCES platform_owner_accounts(id)
  )`);
  if (db.prepare('PRAGMA foreign_key_list(platform_contact_provider_selection)').all()
    .some((foreignKey) => foreignKey.table === 'platform_owner')) {
    db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE platform_contact_provider_selection RENAME TO platform_contact_provider_selection_legacy;
      CREATE TABLE platform_contact_provider_selection (
        channel_id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by TEXT NOT NULL REFERENCES platform_owner_accounts(id)
      );
      INSERT INTO platform_contact_provider_selection (channel_id, provider_id, updated_at, updated_by)
        SELECT channel_id, provider_id, updated_at, updated_by FROM platform_contact_provider_selection_legacy;
      DROP TABLE platform_contact_provider_selection_legacy;
      COMMIT;`);
  }

  function list(clerkId) {
    requireOwner(clerkId);
    const rows = db.prepare('SELECT channel_id AS channelId, provider_id AS providerId FROM platform_contact_provider_selection').all();
    return {
      scope: 'platform_default_selection_only',
      selections: Object.fromEntries(rows.map(({ channelId, providerId }) => [channelId, providerId])),
    };
  }

  function update(input, clerkId) {
    const owner = requireOwner(clerkId);
    if (!input || Array.isArray(input) || typeof input !== 'object'
      || Object.keys(input).sort().join(',') !== 'channel,providerId') {
      fail(400, 'invalid_provider_selection', 'Provide only a channel and a provider option.');
    }
    const { channel, providerId } = input;
    if (typeof channel !== 'string' || !CONTACT_CENTER_CHANNEL_IDS.includes(channel)
      || typeof providerId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(providerId)) {
      fail(400, 'invalid_provider_selection', 'Choose a listed channel and provider option.');
    }
    const supportsChannel = providerId === 'none'
      || CONTACT_CENTER_PROVIDERS.some((entry) => entry.id === providerId && entry.channels.includes(channel));
    if (!supportsChannel) fail(400, 'invalid_provider_selection', 'That provider is not listed for this channel.');

    const now = clock().toISOString();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO platform_contact_provider_selection (channel_id, provider_id, updated_at, updated_by)
        VALUES (?, ?, ?, ?) ON CONFLICT(channel_id) DO UPDATE SET
        provider_id=excluded.provider_id, updated_at=excluded.updated_at, updated_by=excluded.updated_by`)
        .run(channel, providerId, now, owner.id);
      appendAudit(db, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.contact_provider.selected',
        details: { channel, providerId },
        at: now,
      });
    });
    return list(clerkId);
  }

  return Object.freeze({ list, update });
}
