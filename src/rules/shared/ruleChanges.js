import { isDeepStrictEqual } from 'node:util';
import { easternDay, validRuleDate } from './dates.js';
import { ruleCode } from './errors.js';
import { inspectRuleSources } from './sourceEvidence.js';
import { legalStatusOn } from './legalStatus.js';
import { changedEntries, plainFigure, plainReason, plainRuleTitle } from './ruleChangeWords.js';

export const RULE_CHANGES_FORMAT = 'rule-changes/1';
export const RULE_CHANGE_KINDS = ['status', 'figure', 'test', 'new', 'ended'];
const MAX_ENTRIES = 4;

const recordKey = (record) => [record.program, record.jurisdiction, record.id].map(ruleCode).join('\n');
const covers = (version, on) => version.status === 'active' && validRuleDate(version.effective?.from)
  && version.effective.from <= on && (!version.effective.to || version.effective.to >= on);
const versionOn = (record, on) => record?.versions.find((version) => covers(version, on)) ?? null;
/** The last version that ended before a day. It holds the figure people used until then. */
const lastBefore = (record, on) => (record?.versions ?? []).filter((version) => version.status === 'active'
  && validRuleDate(version.effective?.to) && version.effective.to < on)
  .sort((a, b) => b.effective.to.localeCompare(a.effective.to))[0] ?? null;
const shiftDay = (day, by) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);

const isTable = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** What a version answers with, without its citations or the spelling of its fact names, which change no answer. */
function answerOf(version) {
  if (!version) return null;
  const plain = (value) => {
    if (Array.isArray(value)) return value.map(plain);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([key]) => !['legal_basis', 'note', 'notes'].includes(key))
      .map(([key, child]) => [key, key === 'fact' && typeof child === 'string'
        ? child.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase() : plain(child)]));
  };
  const { not_found: _notFound, as_of: _asOf, ...figures } = isTable(version.value) ? version.value : {};
  return { value: isTable(version.value) ? figures : version.value ?? null, logic: plain(version.logic ?? null) };
}

// Some records name a working spreadsheet where a source belongs. Staff can't open it, so it isn't shown as a source.
const WORKING_FILE = /\.xlsx?\b/i;
function sourceOf(version) {
  const basis = (version?.legal_basis ?? []).filter((entry) => entry?.citation && !WORKING_FILE.test(entry.citation));
  const chosen = basis.find((entry) => entry.role === 'sets' && entry.url) ?? basis.find((entry) => entry.url) ?? basis[0];
  if (!chosen) return null;
  return { citation: chosen.citation.replace(/\s*@[a-z-]+/g, ''), ...(/^https:\/\//.test(chosen.url ?? '') ? { url: chosen.url } : {}) };
}

function describe(before, after, record) {
  const words = (version) => (version && version.value !== undefined && version.value !== null && typeof version.value !== 'object'
    ? plainFigure(version.value, { ...record, key: record.id }) : null);
  const tables = [before?.value, after?.value].every((value) => value && typeof value === 'object');
  if (!tables) return { before: words(before), after: words(after) };
  const entries = changedEntries(before.value, after.value, record);
  return { entries: entries.slice(0, MAX_ENTRIES), ...(entries.length > MAX_ENTRIES ? { moreEntries: entries.length - MAX_ENTRIES } : {}) };
}

/**
 * A new proposal, lawsuit or court order. The first time that a rule is recorded as final is not news, because it was
 * final before anyone wrote that down.
 */
function legalStatusChange(was, now, on) {
  const version = versionOn(now, on) ?? now?.versions.at(-1);
  const after = legalStatusOn(version, on);
  const before = legalStatusOn(versionOn(was, on) ?? was?.versions.at(-1), on);
  const same = after.state === before.state && after.since === before.since && after.covers === before.covers;
  // Each year's version of a figure is published anew, so final after final is the ordinary yearly update.
  if (after.state === 'not_recorded' || same || after.state === 'final' && ['not_recorded', 'final'].includes(before.state)) return null;
  return {
    kind: 'status', program: now.program, jurisdiction: now.jurisdiction, title: plainRuleTitle(now.title, now.jurisdiction),
    before: before.state === 'not_recorded' ? null : before.label, after: after.label, starts: after.since, ends: null,
    why: after.note ?? null, source: after.source, rules: [now.id],
  };
}

/**
 * Compares two lists of rule records and returns each rule whose answer differs on the day the newer one was loaded, or
 * on a later day when a dated version starts or ends. `loadedOn` is the day this app began to use the newer rules.
 */
export function compareRuleRecords(older, newer, loadedOn) {
  if (!validRuleDate(loadedOn)) throw new TypeError('A rule comparison needs the day the newer rules were loaded.');
  const oldByKey = new Map(older.map((record) => [recordKey(record), record]));
  const newByKey = new Map(newer.map((record) => [recordKey(record), record]));
  const merged = new Map();
  const addRow = (same, change) => {
    const row = merged.get(same);
    if (!row) { merged.set(same, change); return; }
    row.rules.push(...change.rules);
    if (![row.title, ...row.otherTitles ?? []].includes(change.title)) (row.otherTitles ??= []).push(change.title);
  };
    for (const key of new Set([...oldByKey.keys(), ...newByKey.keys()])) {
    const was = oldByKey.get(key);
    const now = newByKey.get(key);
    const record = now ?? was;
    const versions = [was, now].flatMap((item) => item?.versions ?? []).filter((version) => version.status === 'active');
    const later = versions.flatMap(({ effective }) => [effective?.from, validRuleDate(effective?.to) ? shiftDay(effective.to, 1) : null])
      .filter((day) => day > loadedOn);
    const statusChange = legalStatusChange(was, now, loadedOn);
    if (statusChange) {
      // One order or lawsuit can cover several rules. They share a row.
      const { title, rules, ...shared } = statusChange;
      addRow(JSON.stringify(shared), statusChange);
    }
    let previous = null;
    let listed = false;
    for (const on of [loadedOn, ...new Set(later.sort())]) {
      const used = versionOn(was, on);
      const after = versionOn(now, on);
      if (!used && !after) continue;
      // After a dated figure ended, compare with that figure: "$323 to $335" tells more than "$335".
      const before = used ?? lastBefore(was, on);
      const pair = [answerOf(before), answerOf(after)];
      if (isDeepStrictEqual(...pair) || isDeepStrictEqual(pair, previous)) continue;
      previous = pair;
      // A row that is listed already says when its figure ends.
      if (!after && listed) continue;
      // The version that carries the reason: the one that answers now, or the one that stopped answering.
      const told = after ?? now?.versions.find((version) => version.effective?.from === before?.effective?.from)
        ?? now?.versions.at(-1) ?? before;
      // No law sets an app's own setting, so a change to one is not a rule change.
      if (inspectRuleSources(record, told).appSetting) continue;
      // A first record of a proposal is listed once, as its legal status.
      if (!was && legalStatusOn(after, loadedOn).state === 'proposed') break;
      const kind = !after ? 'ended' : !was ? 'new' : after.logic || before?.logic ? 'test' : 'figure';
      const documented = told.change?.reason !== before?.change?.reason;
      const change = {
        kind, program: record.program, jurisdiction: record.jurisdiction, title: plainRuleTitle(record.title, record.jurisdiction),
        ...describe(before, after, record),
        starts: after ? after.effective.from : null,
        // For a rule that stops later, the last day it still applies.
        ends: after ? after.effective.to ?? null : on > loadedOn ? shiftDay(on, -1) : null,
        // A new rule's note says why the library's keepers collected it, not why a rule changed.
        why: documented && kind !== 'new' ? plainReason(told.change?.reason) : null,
        source: sourceOf(told),
      };
      listed = true;
      // Several rules can change in the same way for the same reason, and the library holds some figures twice. One row
      // then covers them all and names each.
      const oneRow = kind === 'figure' && change.after || kind === 'ended' && change.before;
      const same = JSON.stringify([kind, change.program, change.jurisdiction, change.before, change.after, change.starts, change.ends,
        change.why, change.source?.url ?? change.source?.citation, oneRow ? '' : change.title, oneRow ? '' : change.entries]);
      addRow(same, { ...change, rules: [record.id] });
      if (kind === 'new' || kind === 'ended') break;
    }
  }
  return [...merged.values()].sort((a, b) => RULE_CHANGE_KINDS.indexOf(a.kind) - RULE_CHANGE_KINDS.indexOf(b.kind)
    || a.jurisdiction.localeCompare(b.jurisdiction) || a.program.localeCompare(b.program) || a.title.localeCompare(b.title)
    || (a.starts ?? '').localeCompare(b.starts ?? ''));
}

/** The list that one load of the rules leaves behind for the rule changes page. */
export function ruleChangeList({ older, newer, fromRevision, toRevision, loadedAt = new Date() }) {
  const loadedOn = easternDay(loadedAt);
  return { format: RULE_CHANGES_FORMAT, loadedAt: loadedAt.toISOString(), loadedOn, fromRevision, toRevision,
    changes: compareRuleRecords(older, newer, loadedOn) };
}
export const ruleChangeFileName = (list) => `${list.loadedOn}-${list.toRevision.slice(0, 8)}.json`;
/** One change to a line, so a pull request shows each change once. */
export const ruleChangeFileText = ({ changes, ...list }) => `${JSON.stringify(list, null, 2).slice(0, -2)},
  "changes": [${changes.length ? `\n    ${changes.map((change) => JSON.stringify(change)).join(',\n    ')}\n  ` : ''}]
}
`;
