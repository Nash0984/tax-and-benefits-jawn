import { createPostgresPool } from '../src/database/postgresPool.js';
import { createPostgresPaProgramSharedRuleStore } from '../src/rules/shared/postgresPaProgramStore.js';

const confirmations = process.argv.slice(2)
  .filter((argument) => argument.startsWith('--confirm-database='));
if (confirmations.length !== 1) {
  throw new Error(
    'Refusing to write. Verify the Neon project and branch, then pass --confirm-database=<current database name>.',
  );
}

const expectedDatabase = confirmations[0].slice('--confirm-database='.length);
if (!/^[A-Za-z0-9_-]{1,63}$/.test(expectedDatabase)) {
  throw new Error('Provide a valid PostgreSQL database name after --confirm-database=.');
}

const pool = createPostgresPool();
try {
  const { rows } = await pool.query('SELECT current_database() AS database_name');
  const databaseName = rows[0]?.database_name;
  if (databaseName !== expectedDatabase) {
    throw new Error(`Refusing to write: connected database "${databaseName}" does not match the confirmation.`);
  }

  const result = await createPostgresPaProgramSharedRuleStore({ pool }).migrate();
  console.log(JSON.stringify({
    databaseName,
    manifestSha256: result.manifestSha256,
    recordCount: result.recordCount,
    alreadyInstalled: result.alreadyInstalled,
  }));
} finally {
  await pool.end();
}
