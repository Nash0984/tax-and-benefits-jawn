import { sharedRuleHash, SharedRuleError } from './release.js';
import { reviewMark, settingMark } from './currentness.js';
import { units, periods, object, fail, sortFor, numericLiteral, scalar, numeric, boolean,
  compatible, withTerm, boolTerm, cast } from './types.js';

export const SHARED_COMPILER_VERSION = 'jawn-rule-record-smt/1';

/**
 * Compiles source records, not JavaScript. Typed facts are {value, unit, period}.
 * Annotation text is retained in source evidence, never interpreted as policy.
 */
export function compileSharedRules({ release, scope, targets, facts }) {
  if (!Array.isArray(targets) || targets.length < 1 || targets.length > 30
    || targets.some((id) => typeof id !== 'string' || id.length > 200) || new Set(targets).size !== targets.length
    || !object(facts) || Object.keys(facts).length > 2000) {
    fail('invalid_evaluation', 'Supply 1–30 distinct rule targets and a bounded typed fact object.');
  }
  const lines = [];
  const guards = [];
  const used = new Map();
  const active = new Set();
  const declaredFacts = new Map();
  const resolved = new Map();
  let nodes = 0;
  function fact(name) {
    if (typeof name !== 'string' || name.length > 200) fail('invalid_fact', 'A fact needs a bounded name.');
    if (declaredFacts.has(name)) return declaredFacts.get(name);
    if (!Object.hasOwn(facts, name) || facts[name] === null || facts[name]?.value === null) {
      fail('missing_fact', 'A required fact is missing; no rule outcome was produced.', { fact: name });
    }
    const input = facts[name];
    if (!object(input) || Object.keys(input).some((key) => !['value', 'unit', 'period'].includes(key))
      || !units.has(input.unit) || !periods.has(input.period)) {
      fail('invalid_fact', 'Every fact needs an explicit value, supported unit and period.', { fact: name });
    }
    const value = scalar(input.value, input);
    const symbol = `fact_${declaredFacts.size}`;
    lines.push(`(declare-const ${symbol} ${value.sort})`, `(assert (= ${symbol} ${value.term}))`);
    const term = { ...value, term: symbol, ...(typeof input.value === 'string' ? { given: input.value } : {}) };
    declaredFacts.set(name, term);
    return term;
  }
  function table(id) {
    const selected = select(id);
    const { record, version } = selected;
    if (record.kind !== 'parameter' || !object(version.value) || record.unit === 'json') {
      fail('unsupported_table', 'Lookup requires a typed parameter table.', { ruleId: id });
    }
    return { selected, entries: numbered(version.value, id, record) };
  }
  function numbered(value, id, metadata) {
    const entries = object(value) ? Object.entries(value) : [];
    if (!entries.length || entries.length > 1000 || entries.some(([key]) => !/^-?\d+$/.test(key) || !Number.isSafeInteger(Number(key)))) {
      fail('unsupported_table', 'Lookup keys must be explicit safe integers.', { ruleId: id });
    }
    return entries.map(([key, item]) => [Number(key), scalar(item, metadata)]);
  }
  function byNumber(entries, keyExpression, clamp, depth) {
    let key = numeric(expression(keyExpression, depth + 1));
    if (key.sort !== 'Int') fail('type_mismatch', 'Lookup keys must be whole numbers; keys are never truncated.');
    if (clamp !== undefined) {
      if (!Number.isSafeInteger(clamp)) fail('unsupported_lookup', 'The lookup clamp must be an explicit integer.');
      key = withTerm(key, `(ite (> ${key.term} ${numericLiteral(clamp)}) ${numericLiteral(clamp)} ${key.term})`);
    }
    const matched = entries.map(([n]) => `(= ${key.term} ${numericLiteral(n)})`);
    let value = entries[0][1];
    for (const [n, item] of entries.slice(1)) {
      const metadata = compatible(value, item);
      value = withTerm(metadata, `(ite (= ${key.term} ${numericLiteral(n)}) ${cast(item, metadata.sort)} ${cast(value, metadata.sort)})`);
    }
    return { key, matched, value };
  }
  /**
   * Reads a table by place, such as Alaska's income limits. The place always comes from a
   * supplied fact, so its entry is chosen here. A place that the table leaves out is refused.
   */
  function byPlace(expr, depth) {
    if (Object.keys(expr).some((key) => !['op', 'table', 'levels', 'keys', 'subKey', 'clamp'].includes(key))
      || !Array.isArray(expr.levels) || !expr.levels.length || !object(expr.keys)
      || expr.levels.some((level) => !Object.hasOwn(expr.keys, level))) {
      fail('unsupported_expression', 'A place lookup must name the place it reads at every level.');
    }
    const { record, version } = select(expr.table);
    if (record.kind !== 'parameter' || !object(version.value)) {
      fail('unsupported_table', 'Lookup requires a typed parameter table.', { ruleId: expr.table });
    }
    // These tables state no unit for their figures, only the period they cover.
    const metadata = record.unit === 'json' ? { period: record.period } : record;
    let found;
    for (const level of expr.levels) {
      const key = expression(expr.keys[level], depth + 1);
      const place = key.known ?? key.given;
      if (typeof place !== 'string') fail('unsupported_lookup', 'A place lookup needs a place code from a supplied fact.', { ruleId: expr.table });
      const entries = object(version.value[level]) ? version.value[level]
        : !record.geoLevel || record.geoLevel === level ? version.value : {};
      if (Object.hasOwn(entries, place)) { found = entries[place]; break; }
    }
    if (found === undefined) {
      fail('place_not_covered', 'The rule’s table has no entry for this place; no rule outcome was produced.', { ruleId: expr.table });
    }
    let value;
    if (expr.subKey === undefined) value = scalar(found, metadata);
    else {
      const selected = byNumber(numbered(found, expr.table, metadata), expr.subKey, expr.clamp, depth);
      guards.push(`(or ${selected.matched.join(' ')})`);
      value = selected.value;
    }
    if (['Int', 'Real'].includes(value.sort)) return { ...value, unlabelled: !value.unit };
    return expr.subKey === undefined ? { ...value, known: found } : value;
  }
  function select(id) {
    const selected = release.resolve(id, scope);
    const key = `${selected.record.program}:${selected.record.jurisdiction}:${selected.record.id}:${selected.versionIndex}`;
    if (!used.has(key)) {
      if (used.size >= 500) fail('expression_limit', 'This evaluation exceeds the rule dependency limit.');
      used.set(key, selected);
      for (const input of selected.record.inputs ?? []) {
        // A source annotation is not a unit declaration. Real declarations remain enforced.
        if (units.has(input.unit) && Object.hasOwn(facts, input.fact) && facts[input.fact]?.unit !== input.unit) {
          fail('unit_mismatch', 'A fact conflicts with a unit declared by its source rule.', { fact: input.fact });
        }
      }
    }
    return selected;
  }
  function rule(id, depth = 0) {
    const selected = select(id);
    const key = selected.source.path + ':' + selected.versionIndex;
    if (resolved.has(key)) return resolved.get(key);
    if (active.has(key)) fail('rule_cycle', 'The rule dependency graph contains a cycle.', { ruleId: id });
    active.add(key);
    try {
      const { record, version } = selected;
      if (!units.has(record.unit) || !periods.has(record.period)) fail('unsupported_record', 'The record needs a supported unit and period.', { ruleId: id });
      if (Object.hasOwn(version, 'value') === Object.hasOwn(version, 'logic')) fail('ambiguous_rule', 'A version needs exactly one value or expression.', { ruleId: id });
      let value;
      if (Object.hasOwn(version, 'value')) value = { ...scalar(version.value, record),
        contextualPeriod: record.period === 'none' && record.unit === 'cents' };
      else if (object(version.logic) && Object.keys(version.logic).length === 1 && Object.hasOwn(version.logic, 'expr')) {
        value = expression(version.logic.expr, depth + 1);
      } else if (object(version.logic) && Array.isArray(version.logic.cases) && Object.hasOwn(version.logic, 'default')) {
        const cases = [...version.logic.cases].sort((a, b) => b.priority - a.priority);
        if (cases.some((item) => !Number.isSafeInteger(item.priority))
          || new Set(cases.map((item) => item.priority)).size !== cases.length) {
          fail('ambiguous_priority', 'Exception priorities must be distinct before this record can produce an outcome.', { ruleId: id });
        }
        value = expression(version.logic.default, depth + 1);
        for (const item of cases.reverse()) {
          const condition = boolean(expression(item.when, depth + 1));
          const branch = expression(item.then, depth + 1);
          const metadata = compatible(branch, value);
          value = withTerm(metadata, `(ite ${condition.term} ${cast(branch, metadata.sort)} ${cast(value, metadata.sort)})`);
        }
      } else fail('unsupported_expression', 'The record needs a supported structured expression.', { ruleId: id });
      if (value.sort !== sortFor(record.unit) && !(value.sort === 'Int' && record.unit === 'percent')
        || value.unit && value.unit !== record.unit) {
        fail('unit_mismatch', 'The expression result conflicts with the rule’s declared output unit.', { ruleId: id });
      }
      if (record.unit === 'percent' && value.sort === 'Int') value = { ...value, term: cast(value, 'Real'), sort: 'Real' };
      // "none" does not invent a conversion for source expressions lacking a time annotation.
      if (record.period !== 'none' && !value.literal && record.period !== value.period) {
        fail('period_mismatch', 'The expression result conflicts with the rule’s declared period.', { ruleId: id });
      }
      value = { ...value, unit: record.unit, period: record.period === 'none' ? value.period : record.period, literal: false };
      if (record.bounded_by) {
        const bound = select(record.bounded_by);
        if (!['min', 'max'].includes(bound.record.limit)) fail('authority_required', 'A bound needs an explicit floor or ceiling.', { ruleId: id });
        const limit = rule(record.bounded_by, depth + 1);
        compatible(value, limit);
        guards.push(`(${bound.record.limit === 'min' ? '>=' : '<='} ${value.term} ${limit.term})`);
      }
      const symbol = `rule_${resolved.size}`;
      lines.push(`(declare-const ${symbol} ${value.sort})`, `(assert (= ${symbol} ${value.term}))`);
      value = { ...value, term: symbol };
      resolved.set(key, value);
      return value;
    } finally { active.delete(key); }
  }
  /**
   * Says whether the supplied facts already decide a condition, so a fact that no longer matters is not asked for.
   * A child aged 7 needs no answer to a question about children under 2. The solver checks each decision made here.
   */
  function settle(expr, depth) {
    const found = decide(expr, depth);
    if (found) guards.push(found.known ? found.term : `(not ${found.term})`);
    return found;
  }
  function decide(expr, depth) {
    if (['and', 'or'].includes(expr?.op) && Array.isArray(expr.args)) {
      const parts = expr.args.map((part) => decide(part, depth + 1));
      const deciding = parts.find((part) => part?.known === (expr.op === 'or'));
      if (deciding) return deciding;
      return parts.every(Boolean)
        ? { ...boolTerm(`(${expr.op} ${parts.map(({ term }) => term).join(' ')})`), known: expr.op === 'and' } : null;
    }
    const given = (part) => (object(part) ? Object.keys(part).length === 1 && Object.hasOwn(part, 'fact')
      ? facts[part.fact]?.value : undefined : part);
    const [left, right] = Array.isArray(expr?.args) ? expr.args.map(given) : [];
    const whole = [left, right].every(Number.isSafeInteger);
    const same = whole || [left, right].every((value) => typeof value === 'string');
    const known = expr?.args?.length !== 2 ? given(expr)
      : expr.op === 'eq' && same ? left === right : expr.op === 'ne' && same ? left !== right
        : expr.op === 'lt' && whole ? left < right : expr.op === 'le' && whole ? left <= right
          : expr.op === 'gt' && whole ? left > right : expr.op === 'ge' && whole ? left >= right : undefined;
    return typeof known === 'boolean' ? { ...boolean(expression(expr, depth + 1)), known } : null;
  }
  function expression(expr, depth) {
    if (++nodes > 20000 || depth > 60) fail('expression_limit', 'The expression exceeds the compilation limit.');
    if (!object(expr)) return scalar(expr);
    const keys = Object.keys(expr);
    if (keys.length === 1 && Object.hasOwn(expr, 'fact')) return fact(expr.fact);
    if (keys.length === 1 && typeof expr.ref === 'string') return rule(expr.ref, depth + 1);
    if (Object.hasOwn(expr, 'field') && keys.length === 2 && typeof expr.key === 'string') {
      if (!object(expr.field) || typeof expr.field.ref !== 'string') fail('unsupported_field', 'Field access requires a named parameter record.');
      const selected = select(expr.field.ref);
      if (selected.record.kind !== 'parameter' || !object(selected.version.value)
        || !Object.hasOwn(selected.version.value, expr.key)) fail('missing_field', 'The parameter has no requested field.');
      return scalar(selected.version.value[expr.key]);
    }
    if (expr.op === 'lookup' || expr.op === 'lookupAddl') {
      const allowed = expr.op === 'lookup' ? ['op', 'table', 'key', 'clamp'] : ['op', 'table', 'key', 'addl', 'from'];
      if (keys.some((key) => !allowed.includes(key))) fail('unsupported_expression', 'The lookup contains unknown fields.');
      const { entries } = table(expr.table);
      const selected = byNumber(entries, expr.key, expr.clamp, depth);
      const { key, matched } = selected;
      let { value } = selected;
      if (expr.op === 'lookupAddl') {
        const base = entries.find(([n]) => n === expr.from)?.[1];
        if (!base || !Number.isSafeInteger(expr.from)) fail('unsupported_lookup', 'The extension point must exist in the table.');
        const increment = numeric(rule(expr.addl, depth + 1));
        const metadata = compatible(base, increment);
        value = withTerm(metadata, `(ite (> ${key.term} ${numericLiteral(expr.from)}) (+ ${base.term} (* (- ${key.term} ${numericLiteral(expr.from)}) ${increment.term})) ${value.term})`);
        matched.push(`(> ${key.term} ${numericLiteral(expr.from)})`);
      }
      guards.push(`(or ${matched.join(' ')})`);
      return value;
    }
    if (expr.op === 'geoLookup') return byPlace(expr, depth);
    if (expr.op === 'pct') {
      if (keys.some((key) => !['op', 'of', 'rate', 'mode', 'step'].includes(key))
        || !['floor', 'ceil', 'half-up'].includes(expr.mode)
        || !Number.isSafeInteger(expr.step ?? 1) || (expr.step ?? 1) < 1) fail('unsupported_rounding', 'Percentage calculations need an explicit supported rounding mode.');
      const amount = numeric(expression(expr.of, depth + 1));
      const rate = numeric(expression(expr.rate, depth + 1));
      if (amount.sort !== 'Int' || rate.unit && rate.unit !== 'percent') {
        fail('unit_mismatch', 'Percentage rounding requires whole-unit amounts and a percent.');
      }
      const step = expr.step ?? 1;
      const quotient = `(/ (* ${cast(amount, 'Real')} ${cast(rate, 'Real')}) ${numericLiteral(100 * step)}.0)`;
      const rounded = expr.mode === 'floor' ? `(to_int ${quotient})` : expr.mode === 'ceil' ? `(- (to_int (- ${quotient})))`
        : `(ite (>= ${quotient} 0.0) (to_int (+ ${quotient} 0.5)) (- (to_int (+ (- ${quotient}) 0.5))))`;
      return withTerm(amount, `(* ${rounded} ${step})`);
    }
    if (keys.some((key) => !['op', 'args'].includes(key)) || !Array.isArray(expr.args)
      || expr.args.length < 1 || expr.args.length > 100) fail('unsupported_expression', 'The record contains an unknown expression shape.');
    if (expr.op === 'if') {
      if (expr.args.length !== 3) fail('unsupported_expression', 'The operator has an invalid number of operands.');
      let condition;
      try {
        condition = boolean(expression(expr.args[0], depth + 1));
      } catch (error) {
        const settled = error.code === 'missing_fact' ? settle(expr.args[0], depth + 1) : null;
        if (!settled) throw error;
        condition = settled;
      }
      // When the place settles the condition, the other places' figures and facts are not needed.
      if (typeof condition.known === 'boolean') return expression(expr.args[condition.known ? 1 : 2], depth + 1);
      let yes;
      let no;
      try {
        [yes, no] = expr.args.slice(1).map((value) => expression(value, depth + 1));
      } catch (error) {
        const settled = error.code === 'missing_fact' ? settle(expr.args[0], depth + 1) : null;
        if (!settled) throw error;
        return expression(expr.args[settled.known ? 1 : 2], depth + 1);
      }
      const metadata = compatible(yes, no);
      return withTerm(metadata, `(ite ${condition.term} ${cast(yes, metadata.sort)} ${cast(no, metadata.sort)})`);
    }
    const args = expr.args.map((value) => expression(value, depth + 1));
    const exact = (n) => { if (args.length !== n) fail('unsupported_expression', 'The operator has an invalid number of operands.'); };
    if (['and', 'or', 'not'].includes(expr.op)) {
      if (expr.op === 'not') exact(1);
      args.forEach(boolean);
      const known = args.map((arg) => arg.known);
      const settled = known.some((value) => typeof value !== 'boolean') ? {}
        : { known: expr.op === 'not' ? !known[0] : expr.op === 'and' ? known.every(Boolean) : known.some(Boolean) };
      return { ...boolTerm(`(${expr.op} ${args.map(({ term }) => term).join(' ')})`), ...settled };
    }
    if (['eq', 'ne', 'lt', 'le', 'gt', 'ge'].includes(expr.op)) {
      exact(2);
      const metadata = compatible(args[0], args[1]);
      if (!['eq', 'ne'].includes(expr.op)) args.forEach(numeric);
      const operator = { eq: '=', ne: 'distinct', lt: '<', le: '<=', gt: '>', ge: '>=' }[expr.op];
      const compared = boolTerm(`(${operator} ${args.map((arg) => cast(arg, metadata.sort)).join(' ')})`);
      const place = args.findIndex((arg) => typeof arg.known === 'string');
      const other = expr.args[1 - place];
      return ['eq', 'ne'].includes(expr.op) && place >= 0 && typeof other === 'string'
        ? { ...compared, known: (args[place].known === other) === (expr.op === 'eq') } : compared;
    }
    args.forEach(numeric);
    if (['add', 'sub', 'min', 'max'].includes(expr.op)) {
      const metadata = args.reduce(compatible);
      const terms = args.map((arg) => cast(arg, metadata.sort));
      if (expr.op === 'min' || expr.op === 'max') return withTerm(metadata, terms.reduce((a, b) =>
        `(ite (${expr.op === 'min' ? '<=' : '>='} ${a} ${b}) ${a} ${b})`));
      return withTerm(metadata, terms.length === 1 ? (expr.op === 'sub' ? `(- ${terms[0]})` : terms[0])
        : `(${expr.op === 'add' ? '+' : '-'} ${terms.join(' ')})`);
    }
    if (expr.op === 'mul') {
      const dimensioned = args.filter((arg) => arg.unit && !arg.literal);
      if (dimensioned.length > 1) fail('unit_mismatch', 'Multiplication needs an explicit conversion when both operands carry units.');
      // A number of people times a table amount is an amount, not a number of people.
      const amount = dimensioned[0]?.unit === 'count' ? args.find((arg) => arg.unlabelled) : undefined;
      const metadata = amount ?? dimensioned[0] ?? args[0];
      const sort = args.some((arg) => arg.sort === 'Real') ? 'Real' : 'Int';
      return { ...metadata, sort, term: `(* ${args.map((arg) => cast(arg, sort)).join(' ')})` };
    }
    if (expr.op === 'div') {
      exact(2);
      if (args[0].sort !== 'Int' || args[1].sort !== 'Int' || !args[1].literal) {
        fail('unsupported_rounding', 'Integer division requires a whole-number dividend and a unitless divisor.');
      }
      guards.push(`(> ${args[1].term} 0)`);
      return withTerm(args[0], `(div ${args[0].term} ${args[1].term})`);
    }
    fail('unsupported_operator', 'The source expression operator is not supported.', { operator: expr.op });
  }
  const usedRules = () => [...used.values()].map(({ record, versionIndex, version, source, history, reviewMark: mark, settingMark: setting }) => ({
    record: structuredClone(record), versionIndex, versionHash: sharedRuleHash(version), source, resolution: history,
    ...reviewMark(mark), ...settingMark(setting),
  }));
  const usedMarks = () => ({ ...reviewMark([...used.values()].some((selected) => selected.reviewMark)),
    ...settingMark([...used.values()].some((selected) => selected.settingMark)) });
  let outputs;
  try {
    outputs = targets.map((id) => ({ id, ...rule(id) }));
  } catch (error) {
    if (error instanceof SharedRuleError) {
      error.evidence = { compilerVersion: SHARED_COMPILER_VERSION, release: release.identity,
        scope: structuredClone(scope), inputs: structuredClone(facts), inputHash: sharedRuleHash(facts),
        rules: usedRules(), ...usedMarks() };
    }
    throw error;
  }
  const typedInputs = Object.fromEntries([...declaredFacts.keys()].map((name) => [name, facts[name]]));
  if (Object.keys(facts).some((name) => !declaredFacts.has(name))) fail('unexpected_fact', 'Supply only facts read by the selected rule graph.');
  const rules = usedRules();
  return {
    compilerVersion: SHARED_COMPILER_VERSION, release: release.identity, scope: structuredClone(scope),
    inputs: structuredClone(typedInputs), inputHash: sharedRuleHash(typedInputs), rules,
    ruleHash: sharedRuleHash(rules), outputs,
    smtlib: [...lines, ...guards.map((guard) => `(assert ${guard})`)].join('\n'),
    ...usedMarks(),
  };
}
