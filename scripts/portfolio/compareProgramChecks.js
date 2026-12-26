// Compares the app's own program checks (rules/portfolio) with the shared rule of the same id (rules/shared).
// The app's checks are frozen files, because a saved case keeps the exact check it used. That lets them fall behind
// when a shared limit changes. This finds the ones that did.
import { inspectPortfolioExpression } from '../../src/rules/portfolioExpressions.js';

// The first day the app's checks cover. A check with no start date is compared from here.
export const CHECKS_START = '2025-10-01';
const NO_END = '9999-12-31';

const SHARED_OPERATORS = { le: '<=', lt: '<', ge: '>=', gt: '>', eq: '=', mul: '*', add: '+', sub: '-', div: 'div', if: 'ite' };
// Different words for one fact. Everything else matches on its words alone, in any order.
const SAME_FACT = new Map([
  ['applicantage', 'age'], ['ageyears', 'age'], ['incomemonthlysmi', 'incomemedianstate'], ['monthlysmi', 'incomemedianstate'],
]);

/** One name for a fact, so monthlyGrossIncome and gross_monthly_income match. Units differ but cancel on both sides. */
export function factKey(name) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_').filter((word) => word && word !== 'cents');
  const key = words.sort().join('');
  return SAME_FACT.get(key) ?? key;
}

/** A shared rule's logic written the way the app's checks are, or null when it reads a table or another rule. */
export function sharedLogic(node) {
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  if (!node || typeof node !== 'object') return null;
  if (typeof node.fact === 'string') return node.fact;
  if (!Array.isArray(node.args) || Object.keys(node).some((key) => !['op', 'args'].includes(key))) return null;
  const args = node.args.map(sharedLogic);
  if (args.includes(null)) return null;
  return [SHARED_OPERATORS[node.op] ?? node.op, ...args];
}

function parse(text) {
  const tokens = text.match(/[()]|[^\s()]+/g);
  let position = 0;
  const read = () => {
    const token = tokens[position++];
    if (token !== '(') return token;
    const children = [];
    while (tokens[position] !== ')') children.push(read());
    position += 1;
    return children;
  };
  return read();
}

const isNumber = (value) => typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value);
const isFact = (value) => typeof value === 'string' && !isNumber(value) && !['true', 'false'].includes(value) && !value.startsWith('"');

function facts(tree, found = new Set()) {
  if (Array.isArray(tree)) tree.slice(1).forEach((child) => facts(child, found));
  else if (isFact(tree)) found.add(factKey(tree));
  return found;
}

/** Amounts multiplied by whole numbers, as a map from fact to multiplier. Null when the expression is anything else. */
function linear(tree) {
  if (isNumber(tree)) return new Map([['', Number(tree)]]);
  if (typeof tree === 'string') return isFact(tree) ? new Map([[factKey(tree), 1]]) : null;
  const [operator, ...args] = tree;
  const parts = args.map(linear);
  if (parts.includes(null)) return null;
  const sum = (target, source, factor) => {
    for (const [name, value] of source) target.set(name, (target.get(name) ?? 0) + value * factor);
    return target;
  };
  if (operator === '+') return parts.reduce((total, part) => sum(total, part, 1), new Map());
  if (operator === '-') return parts.slice(1).reduce((total, part) => sum(total, part, -1), new Map(parts[0]));
  if (operator === '*' && parts.length === 2) {
    const number = parts.find((part) => part.size === 1 && part.has(''));
    if (!number) return null;
    return sum(new Map(), parts[parts[0] === number ? 1 : 0], number.get(''));
  }
  return null;
}

const divisor = (a, b) => (b ? divisor(b, a % b) : Math.abs(a));

/** The same text for two expressions that always give the same answer, for the kinds of test these checks use. */
export function canonical(tree) {
  if (!Array.isArray(tree)) return isFact(tree) ? factKey(tree) : tree;
  let [operator, ...args] = tree;
  if (operator === '=>' && args.length === 2) return canonical(['or', ['not', args[0]], args[1]]);
  if (operator === 'not' && Array.isArray(args[0]) && args[0][0] === 'not') return canonical(args[0][1]);
  if (operator === 'or' || operator === 'and') {
    args = args.flatMap((arg) => {
      const child = Array.isArray(arg) && arg[0] === '=>' ? ['or', ['not', arg[1]], arg[2]] : arg;
      return Array.isArray(child) && child[0] === operator ? child.slice(1) : [child];
    });
  }
  if (operator === '>=' || operator === '>') {
    operator = operator === '>=' ? '<=' : '<';
    args = args.toReversed();
  }
  if (['<=', '<'].includes(operator) && args.length === 2) {
    const [left, right] = args.map(linear);
    if (left && right) {
      const total = new Map(left);
      for (const [name, value] of right) total.set(name, (total.get(name) ?? 0) - value);
      const terms = [...total].filter(([, value]) => value !== 0).sort(([a], [b]) => (a < b ? -1 : 1));
      const common = terms.reduce((found, [, value]) => divisor(found, value), 0) || 1;
      return `(${operator} ${terms.map(([name, value]) => `${value / common}${name && `*${name}`}`).join(' ')} 0)`;
    }
  }
  const parts = args.map(canonical);
  if (['and', 'or', '=', '+', '*'].includes(operator)) parts.sort();
  return `(${operator} ${parts.join(' ')})`;
}

export const ruleKey = (id) => String(id).toLowerCase().replaceAll('_', '-');

export function sharedRecordsById(records) {
  const byId = new Map();
  for (const entry of records) {
    for (const id of new Set([entry.record.id, ...(entry.record.former_ids ?? [])].map(ruleKey))) byId.set(id, entry);
  }
  return byId;
}

export function packagePeriod(rules) {
  const starts = rules.map((rule) => rule.effectiveDate).filter(Boolean);
  const ends = rules.map((rule) => rule.effectiveThrough).filter(Boolean);
  return { from: starts.sort().at(-1) ?? CHECKS_START, through: ends.sort()[0] ?? NO_END };
}

const versionPeriod = (version) => ({ from: version.effective.from, through: version.effective.to ?? NO_END });
export const overlaps = (a, b) => a.from <= b.through && b.from <= a.through;
export const activeVersions = (record) => record.versions.filter((version) => version.status === 'active');

/**
 * How one check compares with its shared rule over the days its package covers.
 * same: every version gives the same answer. different: a version reads the same facts and gives another answer.
 * different_facts: the shared rule asks for other facts, so the two cannot be compared by limit.
 */
export function compareCheck(rule, record, period) {
  let tree;
  try { tree = parse(inspectPortfolioExpression(rule.z3Logic).expression); } catch { return { status: 'staff_only' }; }
  const versions = activeVersions(record).filter((version) => overlaps(versionPeriod(version), period));
  if (!versions.length) return { status: 'no_version' };
  const own = canonical(tree);
  const ownFacts = [...facts(tree)].sort().join();
  const compared = versions.map((version) => {
    const logic = sharedLogic(version.logic?.expr);
    if (!logic || [...facts(logic)].sort().join() !== ownFacts) return 'different_facts';
    return canonical(logic) === own ? 'same' : 'different';
  });
  const status = ['different', 'different_facts', 'same'].find((value) => compared.includes(value));
  return { status, versions };
}
