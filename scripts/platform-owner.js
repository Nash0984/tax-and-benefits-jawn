// Run only in the private Shell of the target environment. Setup codes are credentials.
import { createPostgresPool } from '../src/database/postgresPool.js';
import { setupPlatformDatabase } from '../src/database/postgresSetup.js';
import { createPostgresPlatformOwner } from '../src/platform/postgresPlatformOwner.js';

const [command, ...args] = process.argv.slice(2);

try {
  if (command !== 'setup-owner' || args.length > 0) {
    throw new Error('Only setup-owner is supported. Restore the Neon database through its branch recovery workflow; see docs/platform-owner.md.');
  }
  const pool = createPostgresPool();
  try {
    await setupPlatformDatabase(pool);
    const result = await createPostgresPlatformOwner({ pool }).issueSetup();
    console.log('Sign in with your own Clerk identity, then open /platform-owner.html.');
    console.log(`Private, one-time setup code: ${result.code}`);
    console.log(`Expires: ${result.expiresAt}. Never paste this code into chat or a URL.`);
  } finally {
    await pool.end();
  }
} catch (error) {
  console.error(error.code ? error.message : `Platform operation failed: ${error.message}`);
  process.exitCode = 1;
}
