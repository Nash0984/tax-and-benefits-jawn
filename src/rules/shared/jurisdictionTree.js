import { SharedRuleError, ruleCode } from './errors.js';

export class JurisdictionTree {
  #byCode = new Map();

  constructor(rows) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 20000) {
      throw new SharedRuleError('invalid_jurisdiction_tree', 'The jurisdiction hierarchy must contain a bounded list of records.');
    }
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)
        || Object.keys(row).some((key) => !['id', 'name', 'type', 'parents'].includes(key))
        || ['id', 'name', 'type'].some((key) => typeof row[key] !== 'string'
          || !row[key].trim() || row[key].length > 200)
        || !Array.isArray(row.parents) || row.parents.length > 50
        || row.parents.some((parent) => typeof parent !== 'string' || !parent.trim() || parent.length > 200)) {
        throw new SharedRuleError('invalid_jurisdiction_tree', 'A jurisdiction record has an invalid shape.');
      }
      const id = ruleCode(row.id);
      if (this.#byCode.has(id)) {
        throw new SharedRuleError('invalid_jurisdiction_tree', 'Jurisdiction codes must be unique without regard to case.');
      }
      this.#byCode.set(id, Object.freeze({
        id: row.id.trim(),
        name: row.name.trim(),
        type: row.type.trim(),
        parents: Object.freeze([...row.parents]),
      }));
    }
    for (const row of this.#byCode.values()) {
      for (const parent of row.parents) {
        if (!this.#byCode.has(ruleCode(parent))) {
          throw new SharedRuleError('invalid_jurisdiction_tree', 'A jurisdiction refers to an unknown parent.');
        }
      }
    }
    for (const row of this.#byCode.values()) this.#assertAcyclic(row.id);
  }

  #assertAcyclic(start) {
    const active = new Set();
    const complete = new Set();
    const visit = (id) => {
      const key = ruleCode(id);
      if (active.has(key)) {
        throw new SharedRuleError('invalid_jurisdiction_tree', 'The jurisdiction hierarchy contains a cycle.');
      }
      if (complete.has(key)) return;
      active.add(key);
      for (const parent of this.#byCode.get(key).parents) visit(parent);
      active.delete(key);
      complete.add(key);
    };
    visit(start);
  }

  has(id) {
    return this.#byCode.has(ruleCode(id));
  }

  /** The name people use for a jurisdiction, or its code when the tree does not hold it. */
  name(id) {
    return this.#byCode.get(ruleCode(id))?.name ?? id;
  }

  isWithin(descendant, ancestor) {
    return this.chain(descendant).some(({ id }) => ruleCode(id) === ruleCode(ancestor));
  }

  chain(id) {
    const requested = this.#byCode.get(ruleCode(id));
    if (!requested) {
      throw new SharedRuleError('jurisdiction_not_available', 'The requested jurisdiction is not in the installed hierarchy.');
    }
    const links = [];
    const seen = new Set([ruleCode(requested.id)]);
    let level = [requested];
    for (let distance = 0; level.length; distance++) {
      const next = [];
      for (const jurisdiction of level) {
        links.push({ id: jurisdiction.id, distance });
        for (const parent of jurisdiction.parents) {
          const key = ruleCode(parent);
          if (!seen.has(key)) {
            seen.add(key);
            next.push(this.#byCode.get(key));
          }
        }
      }
      level = next;
    }
    return links;
  }
}

export function parseJurisdictionTree(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new SharedRuleError('invalid_jurisdiction_tree', 'The installed jurisdiction hierarchy is not valid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some((key) => !['$comment', 'jurisdictions'].includes(key))) {
    throw new SharedRuleError('invalid_jurisdiction_tree', 'The installed jurisdiction hierarchy has an invalid document shape.');
  }
  return new JurisdictionTree(value.jurisdictions);
}
