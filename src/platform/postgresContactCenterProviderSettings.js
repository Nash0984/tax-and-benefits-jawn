import { withPostgresTransaction } from '../database/postgresPool.js';
import { AppError } from '../errors.js';
import { appendPostgresAudit } from '../audit/postgresAuditLog.js';
import { CONTACT_CENTER_CHANNEL_IDS, CONTACT_CENTER_PROVIDERS } from '../messaging/contactCenterProviderCatalog.js';

const fail = (status, code, message) => { throw new AppError(status, code, message); };

export function createPostgresContactCenterProviderSettings({ pool, requireOwner, clock = () => new Date() }) {
  async function list(clerkId) {
    await requireOwner(clerkId);
    const { rows } = await pool.query(
      'SELECT channel_id AS "channelId", provider_id AS "providerId" FROM platform_contact_provider_selection',
    );
    return {
      scope: 'platform_default_selection_only',
      selections: Object.fromEntries(rows.map(({ channelId, providerId }) => [channelId, providerId])),
    };
  }

  async function update(input, clerkId) {
    const owner = await requireOwner(clerkId);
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
    await withPostgresTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO platform_contact_provider_selection (channel_id, provider_id, updated_at, updated_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (channel_id) DO UPDATE SET
           provider_id = excluded.provider_id,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`,
        [channel, providerId, now, owner.id],
      );
      await appendPostgresAudit(client, {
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
