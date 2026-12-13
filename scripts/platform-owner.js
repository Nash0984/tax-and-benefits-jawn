// Run only in the private Shell of the target environment. Codes are credentials.
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createPostgresPool } from '../src/database/postgresPool.js';
import { setupPlatformDatabase } from '../src/database/postgresSetup.js';
import { createPostgresPlatformOwner } from '../src/platform/postgresPlatformOwner.js';
import {
  createPlatformBackup,
  createPlatformRecoveryProfile,
  generatePlatformRecoveryKeys,
  restorePlatformBackup,
} from '../src/platform/platformRecovery.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const directory = resolve(process.env.DATA_DIRECTORY ?? join(root, 'data'));
const [command, ...args] = process.argv.slice(2);

function option(name) {
  const index = args.indexOf(name);
  if (index === -1 || args.indexOf(name, index + 1) !== -1
    || !args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`Provide ${name} once with a value.`);
  }
  return args[index + 1];
}
function assertArguments(allowed) {
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    if (!allowed.includes(value) || args.indexOf(value) !== args.lastIndexOf(value)) {
      throw new Error(`Unsupported or repeated recovery argument: ${value}`);
    }
    if (value !== '--confirm-stopped' && value !== '--accept-damaged-target') index++;
  }
}
function requiredFlags(names) {
  for (const name of names) option(name);
}
async function promptPassphrase() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Run recovery key operations in a private interactive Shell so the passphrase is not echoed or piped.');
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  try {
    const passphrase = await terminal.question('Recovery-key passphrase (20+ characters): ', { hideEchoBack: true });
    const confirmation = await terminal.question('Confirm recovery-key passphrase: ', { hideEchoBack: true });
    if (passphrase !== confirmation || Buffer.byteLength(passphrase) < 20) {
      throw new Error('Passphrases must match and be at least 20 bytes.');
    }
    return Buffer.from(passphrase, 'utf8');
  } finally { terminal.close(); }
}

try {
  if (command === 'setup-owner' && args.length === 0) {
    const pool = createPostgresPool();
    try {
      await setupPlatformDatabase(pool);
      const result = await createPostgresPlatformOwner({ pool }).issueSetup();
      console.log('Sign in with your own Clerk identity, then open /platform-owner.html.');
      console.log(`Private, one-time setup code: ${result.code}`);
      console.log(`Expires: ${result.expiresAt}. Never paste this code into chat or a URL.`);
    } finally { await pool.end(); }
  } else if (command === 'recovery-keygen') {
    assertArguments(['--directory']);
    requiredFlags(['--directory']);
    const passphrase = await promptPassphrase();
    try {
      const { keyDirectory } = generatePlatformRecoveryKeys(option('--directory'), passphrase);
      console.log(`Created encrypted platform recovery keys in ${keyDirectory}. Keep them outside the app and source control.`);
    } finally { passphrase.fill(0); }
  } else if (command === 'recovery-init') {
    assertArguments(['--profile', '--environment', '--identity-realm', '--key-directory']);
    requiredFlags(['--profile', '--environment', '--identity-realm', '--key-directory']);
    const result = createPlatformRecoveryProfile({
      dataDirectory: directory, profilePath: option('--profile'), environment: option('--environment'),
      identityRealm: option('--identity-realm'), keyDirectory: option('--key-directory'),
    });
    console.log(`Pinned the ${result.environment} platform recovery profile. Store it separately from the app and backups.`);
  } else if (command === 'recovery-backup') {
    assertArguments(['--profile', '--key-directory', '--output']);
    requiredFlags(['--profile', '--key-directory', '--output']);
    const passphrase = await promptPassphrase();
    try {
      const result = createPlatformBackup({
        dataDirectory: directory, profilePath: option('--profile'), keyDirectory: option('--key-directory'),
        backupPath: option('--output'), passphrase,
      });
      console.log(`Created encrypted, signed platform recovery backup at ${result.backupPath}.`);
    } finally { passphrase.fill(0); }
  } else if (command === 'recovery-restore') {
    assertArguments(['--profile', '--key-directory', '--from', '--confirm-stopped', '--accept-damaged-target']);
    requiredFlags(['--profile', '--key-directory', '--from']);
    const passphrase = await promptPassphrase();
    try {
      const result = restorePlatformBackup({
        dataDirectory: directory, profilePath: option('--profile'), keyDirectory: option('--key-directory'),
        backupPath: option('--from'), confirmStopped: args.includes('--confirm-stopped'),
        acceptDamagedTarget: args.includes('--accept-damaged-target'), passphrase,
      });
      console.log(`Restored ${result.environment} platform ownership and audit history. Unused setup codes were removed.`);
    } finally { passphrase.fill(0); }
  } else {
    throw new Error('Use setup-owner; recovery-keygen --directory DIR; recovery-init --profile FILE --environment ENV --identity-realm LABEL --key-directory DIR; recovery-backup --profile FILE --key-directory DIR --output FILE; or recovery-restore --profile FILE --key-directory DIR --from FILE --confirm-stopped [--accept-damaged-target].');
  }
} catch (error) {
  console.error(error.code ? error.message : `Platform operation failed: ${error.message}`);
  process.exitCode = 1;
}
