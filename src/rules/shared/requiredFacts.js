import { SharedRuleError } from './errors.js';

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Lists the facts a rule reads, its own and those of every rule it rests on, with the source's own description.
 * Some facts matter only for some people. The description says so, and the evaluator asks for one only when it matters.
 */
export function requiredFacts(release, id, scope) {
  const facts = new Map();
  const seen = new Set();
  const rules = [id];
  function read(value, inputs) {
    if (Array.isArray(value)) value.forEach((item) => read(item, inputs));
    if (!object(value)) return;
    if (typeof value.fact === 'string') {
      const input = inputs.find(({ fact }) => fact === value.fact);
      if (!facts.has(value.fact)) facts.set(value.fact, { fact: value.fact, unit: input?.unit ?? null, description: input?.description ?? null });
    }
    for (const key of ['ref', 'table', 'addl']) if (typeof value[key] === 'string') rules.push(value[key]);
    Object.values(value).forEach((item) => read(item, inputs));
  }
  while (rules.length && seen.size < 500) {
    const next = rules.shift();
    if (seen.has(next)) continue;
    seen.add(next);
    let selected;
    try {
      selected = release.resolve(next, scope);
    } catch (error) {
      // A rule that cannot answer is refused with its own reason when it is looked up or evaluated.
      if (!(error instanceof SharedRuleError)) throw error;
      continue;
    }
    if (selected.record.bounded_by) rules.push(selected.record.bounded_by);
    read(selected.version.logic, selected.record.inputs ?? []);
  }
  return [...facts.values()];
}
