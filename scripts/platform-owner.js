// Run only in the private Shell of the target environment. Codes are credentials.
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv.slice(2).join(' ') !== 'setup-owner') {
  console.error('Use: node scripts/platform-owner.js setup-owner');
  process.exit(1);
}
const directory = resolve(process.env.DATA_DIRECTORY ?? join(root, 'data'));
mkdirSync(directory, { recursive: true });
const db = openPlatformDatabase(join(directory, 'platform.db'));
try {
  const result = createPlatformOwner({ db }).issueSetup();
  console.log('Sign in with your own Clerk identity, then open /platform-owner.html.');
  console.log(`Private, one-time setup code: ${result.code}`);
  console.log(`Expires: ${result.expiresAt}. Never paste this code into chat or a URL.`);
} catch (error) {
  console.error(error.code ? error.message : 'Could not create platform-owner setup. Check the private platform store.');
  process.exitCode = 1;
} finally {
  db.close();
}
