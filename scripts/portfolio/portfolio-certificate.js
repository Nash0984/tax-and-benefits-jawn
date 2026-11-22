import { closeSync, openSync, readSync, writeFileSync } from 'node:fs';
import { checkPortfolioCertificate, producePortfolioCertificate } from './cpcCertificate.js';

const USAGE = `Usage:
  node scripts/portfolio/portfolio-certificate.js produce <evidence.json> <rule-count> <new-certificate.json> <cvc5>
  node scripts/portfolio/portfolio-certificate.js check <evidence.json> <rule-count> <certificate.json> <ethos> <Cpc.eo>`;

function readJson(path) {
  const limit = 8 * 1024 * 1024;
  const fd = openSync(path, 'r');
  try {
    const bytes = Buffer.alloc(limit + 1);
    let size = 0;
    while (size < bytes.length) {
      const n = readSync(fd, bytes, size, bytes.length - size);
      if (!n) break;
      size += n;
    }
    if (size > limit) throw new Error('Input JSON exceeds the offline certificate size limit.');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
  } catch {
    throw new Error('Input must be valid UTF-8 JSON within the offline certificate size limit.');
  } finally {
    closeSync(fd);
  }
}

const [action, evidencePath, count, certificatePath, bin, signature, ...extra] = process.argv.slice(2);
try {
  if (!evidencePath || !/^[1-9]\d?$/.test(count ?? '') || !certificatePath || !bin || extra.length
    || !(action === 'produce' && !signature || action === 'check' && signature)) {
    throw new Error(USAGE);
  }
  const evidence = readJson(evidencePath);
  if (action === 'produce') {
    const certificate = producePortfolioCertificate(evidence, Number(count), bin);
    writeFileSync(certificatePath, JSON.stringify(certificate) + '\n', { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ status: 'certificate_produced_unchecked', targetSha256: certificate.targetSha256 }));
  } else {
    console.log(JSON.stringify(checkPortfolioCertificate(evidence, Number(count), readJson(certificatePath), { ethos: bin, signature })));
  }
} catch (error) {
  console.error(error.code ? `Certificate operation failed (${error.code}).` : error.message);
  process.exitCode = 1;
}
