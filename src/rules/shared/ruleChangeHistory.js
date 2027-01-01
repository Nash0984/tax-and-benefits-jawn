import { readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installedSharedRules } from './release.js';
import { easternDay, validRuleDate } from './dates.js';
import { LEGAL_STATUS_LABELS } from './legalStatus.js';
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
 * The three questions staff bring to the page, each with its own view:
 *   dated        what the law changed: amounts and rules that started in the year before they were loaded, or start later
 *   court        what is only proposed, or is being fought over in court
 *   corrections  what this app had wrong, had missing or no longer uses, in rules that were in effect all along
 */
export const RULE_CHANGE_VIEWS = ['dated', 'court', 'corrections'];
// What staff must not use comes before what they only need to know about.
const COURT_ORDER = ['stopped', 'challenged', 'proposed', 'final', 'not_recorded'];
const CORRECTION_GROUPS = { figure: 'corrected', test: 'corrected', ended: 'removed', new: 'added' };
const yearBefore = (day) => `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;

/** The view that a change belongs to and the day it is listed under. A rule that stops is listed under its last day. */
function placeInViews(change, loadedOn) {
  if (change.kind === 'status') return { view: 'court', day: change.starts };
  const day = change.kind === 'ended' ? change.ends : change.starts;
  return day && day >= yearBefore(loadedOn) ? { view: 'dated', day } : { view: 'corrections', day: loadedOn, group: CORRECTION_GROUPS[change.kind] };
}

/** The library can hold one figure under several ids. Staff need to read it once, with the newest earlier figure. */
function withoutRepeats(changes) {
  const rows = new Map();
  for (const change of changes) {
    const key = JSON.stringify([change.view, change.program, change.jurisdiction, change.kind, change.title, change.starts, change.ends,
      change.after ?? [change.before, change.entries, change.why]]);
    const row = rows.get(key);
    if (!row || change.loadedOn === row.loadedOn && change.rules[0] > row.rules[0]) rows.set(key, change);
  }
  return [...rows.values()];
}

/** Two rules that say the same thing to staff share a row: one amount that moved the same way, or one court case. */
const sameForStaff = (a, b, view) => a.kind === b.kind && (view === 'court'
  ? a.legalStatuses.length > 0 && JSON.stringify(a.legalStatuses) === JSON.stringify(b.legalStatuses)
  : a.kind === 'figure' && a.before && a.after && a.before === b.before && a.after === b.after && a.starts === b.starts && a.ends === b.ends
    && /[$%]/.test(a.after) && JSON.stringify(a.legalStatuses) === JSON.stringify(b.legalStatuses));

/**
 * What staff see on the rule changes page. A jurisdiction brings its own changes, those of the places inside it, and
 * those above it, because federal changes apply there too. Changes come in blocks: one program in one place on one day.
 * Inside a block, changes made for the same reason from the same source share one note, so the reason is said once.
 */
export function listRuleChanges({ jurisdiction = '', program = '', view = 'dated', offset = 0, limit = 15 } = {}, {
  history = installedHistory(), release = installedSharedRules(), today = easternDay(new Date()),
} = {}) {
  const applies = (id) => !jurisdiction || release.isJurisdictionWithin(id, jurisdiction) || release.isJurisdictionWithin(jurisdiction, id);
  // A proposal is not in effect, so it is listed under courts and proposals and never as a new rule.
  const proposed = new Set(history.flatMap((list) => list.changes.filter(({ kind, after }) => kind === 'status' && after === LEGAL_STATUS_LABELS.proposed)
    .flatMap(({ rules }) => rules)));
  const listed = (change) => applies(change.jurisdiction) && !(change.kind === 'new' && change.rules.every((id) => proposed.has(id)));
  const inPlace = withoutRepeats(history.flatMap((list) => list.changes.filter(listed)
    .map((change) => ({ ...change, program: programDisplayName(change.program), loadedOn: list.loadedOn, ...placeInViews(change, list.loadedOn) }))));
  const inProgram = inPlace.filter((change) => !program || change.program === program);
  const inView = inProgram.filter((change) => change.view === view);
  const programs = new Map();
  for (const change of inPlace) if (change.view === view) programs.set(change.program, (programs.get(change.program) ?? 0) + 1);

  const name = release.jurisdictionName;
  // One row can cover several rules, so each status that differs is shown once.
  const statusesFor = (change) => {
    const on = change.starts && change.starts > today ? change.starts : today;
    const found = change.rules.map((id) => release.legalStatus(id, change.jurisdiction, { on, asOf: today }))
      .filter((status) => status && status.state !== 'not_recorded').map(({ orderOnDay, ...status }) => status);
    return [...new Map(found.map((status) => [JSON.stringify(status), status])).values()];
  };
  // A figure that runs out months from now has no replacement to act on yet, so it waits at the end of the list.
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + 60 * 86_400_000).toISOString().slice(0, 10);
  const blocks = new Map();
  for (const change of inView) {
    const legalStatuses = statusesFor(change);
    const section = view === 'court' ? legalStatuses[0]?.state ?? 'not_recorded' : change.group ?? (change.kind === 'ended' && change.day > soon ? 'later' : change.day);
    const key = JSON.stringify([section, change.jurisdiction, change.program]);
    if (!blocks.has(key)) blocks.set(key, { section, program: change.program, jurisdiction: change.jurisdiction, count: 0, notes: new Map() });
    const block = blocks.get(key);
    block.count += 1;
    const { view: _view, day: _day, group: _group, program: _program, jurisdiction: _jurisdiction, why, source, rules, ...row } = change;
    const note = JSON.stringify([why, source?.url ?? source?.citation]);
    if (!block.notes.has(note)) block.notes.set(note, { why, source, changes: [] });
    const entry = { ...row, rules, legalStatuses };
    const twin = [...block.notes.values()].flatMap(({ changes }) => changes).find((other) => sameForStaff(other, entry, view));
    if (!twin) { block.notes.get(note).changes.push(entry); continue; }
    twin.rules = [...twin.rules, ...rules];
    twin.otherTitles = [...new Set([...twin.otherTitles ?? [], entry.title, ...entry.otherTitles ?? []])].filter((title) => title !== twin.title);
  }
  const own = ({ jurisdiction: id }) => (id === jurisdiction ? 0 : id === 'US' ? 2 : 1);
  const groups = Object.values(CORRECTION_GROUPS);
  const fixedOrder = { court: COURT_ORDER, corrections: groups }[view];
  const sectionOrder = (a, b) => (fixedOrder ? fixedOrder.indexOf(a) - fixedOrder.indexOf(b)
    : Number(a === 'later') - Number(b === 'later') || b.localeCompare(a));
  const ordered = [...blocks.values()].sort((a, b) => sectionOrder(a.section, b.section) || own(a) - own(b)
    || a.program.localeCompare(b.program) || a.jurisdiction.localeCompare(b.jurisdiction))
    .map((block) => ({ ...block, jurisdiction: { id: block.jurisdiction, name: name(block.jurisdiction) },
      // The reason that explains the most comes first. Changes with no recorded reason come last.
      notes: [...block.notes.values()].filter(({ changes }) => changes.length).map((note) => ({ ...note, changes: note.changes.sort((a, b) =>
        RULE_CHANGE_KINDS.indexOf(a.kind) - RULE_CHANGE_KINDS.indexOf(b.kind) || a.title.localeCompare(b.title, 'en', { numeric: true })) }))
        .sort((a, b) => Number(!a.why) - Number(!b.why) || b.changes.length - a.changes.length) }));
  const sections = new Map();
  for (const block of ordered) sections.set(block.section, (sections.get(block.section) ?? 0) + block.count);
  return {
    // The list starts with the first release that was compared. Older changes were not recorded.
    startsOn: history.at(-1)?.loadedOn ?? null,
    updatedOn: history[0]?.loadedOn ?? null,
    includesInstalledRules: history[0]?.toRevision === release.identity.revision,
    jurisdiction: jurisdiction ? { id: jurisdiction, name: name(jurisdiction) } : null,
    jurisdictions: [...new Set(history.flatMap((list) => list.changes.map((change) => change.jurisdiction)))]
      .map((id) => ({ id, name: name(id) })).sort((a, b) => a.name.localeCompare(b.name)),
    programs: [...programs].map(([label, count]) => ({ name: label, count })).sort((a, b) => a.name.localeCompare(b.name)),
    view,
    views: Object.fromEntries(RULE_CHANGE_VIEWS.map((item) => [item, inProgram.filter((change) => change.view === item).length])),
    sections: [...sections].map(([id, count]) => ({ id, count })),
    total: inView.length, totalBlocks: ordered.length, offset, limit,
    blocks: ordered.slice(offset, offset + limit),
  };
}
