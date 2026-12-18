import { listAgencyPacks } from '../interviews/agencyPackLoader.js';
import { familyForLocalProgram } from './programFamilies.js';

function packDirectories(packsDir) {
  return listAgencyPacks(packsDir)
    .filter((pack) => pack.directory && Array.isArray(pack.directory.listings));
}

function isApprovedUrl(value, allowedDomains) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    return allowedDomains.some((domain) => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function listApprovedSourceDomains(packsDir) {
  const domains = new Set();
  for (const pack of packDirectories(packsDir)) {
    for (const domain of pack.directory.allowedSourceDomains || []) {
      if (typeof domain === 'string' && domain.trim()) {
        domains.add(domain.trim().toLowerCase());
      }
    }
  }
  return [...domains].sort();
}

export function getProgramDirectoryMetadata(packsDir) {
  const packs = packDirectories(packsDir);
  const reviewedDates = packs
    .map((pack) => pack.directory.reviewedOn)
    .filter((value) => typeof value === 'string' && value.trim())
    .sort();
  const jurisdictionNames = packs
    .map((pack) => pack.jurisdictionName || pack.jurisdictionCode)
    .filter(Boolean);
  const scope = jurisdictionNames.length
    ? `${jurisdictionNames.join(', ')} primary sources`
    : 'configured agency packs';
  return Object.freeze({
    title: 'Benefits and services directory',
    reviewedOn: reviewedDates.at(-1) ?? null,
    coverageNote:
      `The broader program catalog includes selected programs documented in ${scope} as jurisdiction-specific listings. Program families without a local listing require separate authority, source, rule and pathway configuration; family counts are not nationwide executable coverage.`,
    disclaimer:
      'Use the listed primary source to confirm program requirements and deadlines. The responsible authority controls eligibility decisions and final application processing; available platform workflows vary by program and jurisdiction.',
  });
}

export const PROGRAM_DIRECTORY_METADATA = getProgramDirectoryMetadata();

export function listProgramDirectory(packsDir) {
  const listings = [];
  for (const pack of packDirectories(packsDir)) {
    const reviewedOn = pack.directory.reviewedOn ?? null;
    const allowedDomains = (pack.directory.allowedSourceDomains || [])
      .filter((domain) => typeof domain === 'string' && domain.trim())
      .map((domain) => domain.trim().toLowerCase());
    for (const program of pack.directory.listings) {
      if (!isApprovedUrl(program.sourceUrl, allowedDomains)) {
        throw new TypeError(`Directory listing ${program.id} has an unapproved sourceUrl for pack ${pack.jurisdictionCode}.`);
      }
      if (program.actionUrl && !isApprovedUrl(program.actionUrl, allowedDomains)) {
        throw new TypeError(`Directory listing ${program.id} has an unapproved actionUrl for pack ${pack.jurisdictionCode}.`);
      }
      listings.push({
        ...program,
        ...familyForLocalProgram(program.familyId),
        sourceCodes: Array.isArray(program.sourceCodes) ? [...program.sourceCodes] : [],
        reviewedOn: program.reviewedOn ?? reviewedOn,
      });
    }
  }
  return listings;
}
