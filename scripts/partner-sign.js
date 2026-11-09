// A partner's whole toolkit, using only Node: make a key pair, then sign a record for the state.
//   node scripts/partner-sign.js keys my-partner        writes my-partner.key (keep private) and my-partner.pub (send to the state)
//   node scripts/partner-sign.js sign my-partner.key record.json    prints the JSON body to POST to /api/partner/records
import { generateKeyPairSync, sign, createPrivateKey } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { canonicalJson } from '../src/partners/canonicalJson.js';

const [command, first, second] = process.argv.slice(2);

if (command === 'keys' && first) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the person running this script names their own files
  writeFileSync(`${first}.key`, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the person running this script names their own files
  writeFileSync(`${first}.pub`, publicKey.export({ type: 'spki', format: 'pem' }));
  console.log(`Wrote ${first}.key (private, keep it safe) and ${first}.pub (send to the state).`);
} else if (command === 'sign' && first && second) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the person running this script names their own files
  const record = JSON.parse(readFileSync(second, 'utf8'));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the person running this script names their own files
  const signature = sign(null, Buffer.from(canonicalJson(record), 'utf8'), createPrivateKey(readFileSync(first))).toString('base64');
  console.log(JSON.stringify({ record, signature }, null, 2));
} else {
  console.error('Use: keys NAME  or  sign PRIVATE_KEY_FILE RECORD_JSON_FILE');
  process.exit(1);
}
