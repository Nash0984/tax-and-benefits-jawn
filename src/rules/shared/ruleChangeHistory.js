import { readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installedSharedRules } from './release.js';
import { easternDay, validRuleDate } from './dates.js';
import { RULE_CHANGE_KINDS, RULE_CHANGES_FORMAT } from './ruleChanges.js';
import { programDisplayName } from './ruleChangeWords.js';

export const RULE_CHANGES_DIRECTORY = fileURLToPath(new URL('../../../rules/rule-changes/', import.meta.url));
const REVISION = /^[a-f0-9]{40}$/;

/** Reads every list of rule changes, newest first. Each list compares one loaded release with the one before it. */
export function loadRuleChangeHistory(directory = RULE_CHANGES_DIRECTORY) {
  const baseDirectory = resolve(directory);
  return readdirSync(baseDirectory).filter((name) => name.endsWith('.json')).map((name) => {
    const filePath = resolve(baseDirectory, name);
    if (!filePath.startsWith(baseDirectory + sep)) {
      throw new Error(`The list of rule changes in ${name} is outside the changes directory.`);
    }
    const list = JSON.parse(readFileSync(filePath, 'utf8'));
    if (list.format !== RULE_CHANGES_FORMAT || !validRuleDate(list.loadedOn) || Number.isNaN(Date.parse(list.loadedAt))
      || !REVISION.test(list.fromRevision ?? '') || !REVISION.test(list.toRevision ?? '') || !Array.isArray(list.changes)
      || list.changes.some((change) => !RULE_CHANGE_KINDS.includes(change.kind) || !change.program || !change.jurisdiction || !change.title)) {
      throw new Error(`The list of rule changes in ${name} is not valid.`);
    }
    return list;
  }).sort((a, b) => Date.parse(b.loadedAt) - Date.parse(a.loadedAt));
}

let installed;
const installedHistory = () => { installed ??= loadRuleChangeHistory(); return installed; };

/**
 * What staff see on the rule changes page. A jurisdiction brings its own changes, those of the places inside it, and
 * those above it, because federal changes apply there too.
 */
export function listRuleChanges({ jurisdiction = '', program = '', kind = '', offset = 0, limit = 25 } = {}, {
  history = installedHistory(), release = installedSharedRules(), today = easternDay(new Date()),
} = {}) {
  const applies = (id) => !jurisdiction || release.isJurisdictionWithin(id, jurisdiction) || release.isJurisdictionWithin(jurisdiction, id);
  const inPlace = history.flatMap((list) => list.changes.filter((change) => applies(change.jurisdiction))
    .map((change) => ({ ...change, date: list.loadedOn })));
  const programs = new Map();
  for (const change of inPlace) {
    const name = programDisplayName(change.program);
    programs.set(name, (programs.get(name) ?? 0) + 1);
  }
  const inProgram = inPlace.filter((change) => !program || programDisplayName(change.program) === program);
  const matching = inProgram.filter((change) => !kind || change.kind === kind);
  const own = (change) => (change.jurisdiction === jurisdiction ? 0 : change.jurisdiction === 'US' ? 2 : 1);
  matching.sort((a, b) => b.date.localeCompare(a.date) || RULE_CHANGE_KINDS.indexOf(a.kind) - RULE_CHANGE_KINDS.indexOf(b.kind)
    || own(a) - own(b) || programDisplayName(a.program).localeCompare(programDisplayName(b.program)) || a.title.localeCompare(b.title));
  const days = new Map();
  for (const change of matching) days.set(change.date, (days.get(change.date) ?? 0) + 1);
  const name = release.jurisdictionName;
  // One row can cover several rules, so each status that differs is shown once.
  const statusesFor = (change) => {
    const on = change.starts && change.starts > today ? change.starts : today;
    const found = change.rules.map((id) => release.legalStatus(id, change.jurisdiction, { on, asOf: today }))
      .filter((status) => status && status.state !== 'not_recorded').map(({ orderOnDay, ...status }) => status);
    return [...new Map(found.map((status) => [JSON.stringify(status), status])).values()];
  };
  return {
    // The list starts with the first release that was compared. Older changes were not recorded.
    startsOn: history.at(-1)?.loadedOn ?? null,
    updatedOn: history[0]?.loadedOn ?? null,
    includesInstalledRules: history[0]?.toRevision === release.identity.revision,
    jurisdiction: jurisdiction ? { id: jurisdiction, name: name(jurisdiction) } : null,
    jurisdictions: [...new Set(history.flatMap((list) => list.changes.map((change) => change.jurisdiction)))]
      .map((id) => ({ id, name: name(id) })).sort((a, b) => a.name.localeCompare(b.name)),
    programs: [...programs].map(([label, count]) => ({ name: label, count })).sort((a, b) => a.name.localeCompare(b.name)),
    kinds: Object.fromEntries(RULE_CHANGE_KINDS.map((item) => [item, inProgram.filter((change) => change.kind === item).length])),
    days: [...days].map(([date, count]) => ({ date, count })),
    total: matching.length, offset, limit,
    changes: matching.slice(offset, offset + limit).map((change) => ({
      ...change, program: programDisplayName(change.program), jurisdiction: { id: change.jurisdiction, name: name(change.jurisdiction) },
      // Where the rule stands today, which can be later news than the change itself.
      legalStatuses: statusesFor(change),
    })),
  };
}
