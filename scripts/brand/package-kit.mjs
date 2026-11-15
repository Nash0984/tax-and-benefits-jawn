// Package only the current proposal and identified owner-design evidence.
import { readFileSync, writeFileSync, readdirSync, existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const out = resolve(import.meta.dirname, '../../generated-artifacts/jawn-brand-kit');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const files = readdirSync(out).filter(name =>
  /\.(?:md|css|tailwind\.mjs|tokens\.json)$/.test(name) ||
  /^history-(?:\d+|contact-\d+)\.jpg$/.test(name) ||
  ['review.html','history.html','identity.json','sources.json','components.json',
    'contrast.json','history-records.json','browser-check.json','history-check.json',
    'THIRD-PARTY-NOTICES.txt'].includes(name));
for (const name of ['review.html','history.html','history-records.json','browser-check.json','history-check.json']) {
  if (!files.includes(name)) throw new Error(`Missing required release evidence: ${name}`);
}
for (const name of readdirSync(resolve(out, 'references'))) {
  if (/^\d+\.svg$/.test(name) || /^miro-.*\.svg$/.test(name) || name === 'jawn-early-branding.png') {
    files.push(`references/${name}`);
  }
}
files.sort();
const entries = files.map(path => {
  const bytes = readFileSync(resolve(out, path));
  return {path,bytes:bytes.length,sha256:sha(bytes),
    purpose:path.startsWith('references/')?'historical owner-design evidence':path.includes('check')?'release validation':'proposal and portable handoff'};
});
const contentHash = sha(JSON.stringify(entries));
const manifestPath = resolve(out, 'release-manifest.json');
const old = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath,'utf8')) : null;
const manifest = {
  schemaVersion:1,
  releaseId:`jawn-brand-draft-${contentHash.slice(0,12)}`,
  createdAt:old?.contentHash===contentHash?old.createdAt:new Date().toISOString(),
  status:'proposed',approved:false,applicationApplied:false,
  originalHistoricalDesignDate:'Unknown unless identified in its original source; createdAt dates this package, not those designs.',
  contentHash,
  scope:'Current proposal, portable handoff, selected actual historical sheets for all 12 reference-board systems, early logo sheet, source/coverage records and checks. Not an account-wide completeness claim.',
  excluded:'Unrelated external organizations’ screenshots, private biography, stale screenshot captures and prior delivery receipts.',
  hashing:'SHA-256 over bytes. Manifest excludes itself; ZIP hash is recorded in the external delivery receipt.',
  files:entries,
};
writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
const archive=resolve(out,'JAWN-Brand-Identity-Kit.zip');
if(existsSync(archive))unlinkSync(archive);
execFileSync('zip',['-q',archive,...files,'release-manifest.json'],{cwd:out});
const receipt={
  schemaVersion:1,releaseId:manifest.releaseId,createdAt:manifest.createdAt,
  archiveSha256:sha(readFileSync(archive)),
  reviewSha256:sha(readFileSync(resolve(out,'review.html'))),
  manifestSha256:sha(readFileSync(manifestPath)),
  fileCount:entries.length,
};
writeFileSync(resolve(out,'package-receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt,null,2));
