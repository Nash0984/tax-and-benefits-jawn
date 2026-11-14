import { validPortfolioFact } from './portfolioFactSchema.js';

const OPERATORS = new Set(['and', 'or', 'not', '=>', 'xor', '=', 'distinct', '<', '<=', '>', '>=', '+', '-', '*', '/', 'div', 'mod', 'ite', 'to_real', 'to_int', 'abs']);
const SYMBOL = /^[A-Za-z][A-Za-z0-9_]{0,95}$/;
const numeric = (value) => /^-?\d+(\.\d+)?$/.test(value);

// Restricted SMT-LIB assertions only; Z3 itself parses/types/checks the emitted
// SMT. No eval, executable imports, solver commands, network or user endpoints.
export function inspectPortfolioExpression(logic) {
  if (typeof logic !== 'string' || logic.length > 16000) throw new Error('Encoding exceeds supported input size.');
  const tokens = logic.match(/"(?:[^"]|"")*"|;[^\n]*|[()]|[^\s()]+/g)?.filter((token) => !token.startsWith(';')) ?? [];
  let position = 0;
  const read = (depth = 0) => {
    if (depth > 40 || position >= tokens.length) throw new Error('Invalid or overly nested SMT expression.');
    const token = tokens[position++];
    if (token !== '(') {
      if (token === ')') throw new Error('Unexpected closing delimiter.');
      return token;
    }
    const children = [];
    while (tokens[position] !== ')') children.push(read(depth + 1));
    position += 1;
    return children;
  };
  const assertions = [];
  const declared = new Map();
  while (position < tokens.length) {
    const command = read();
    if (Array.isArray(command) && command[0] === 'declare-const' && command.length === 3
      && SYMBOL.test(command[1]) && !command[1].startsWith('portfolio_check_')
      && !['constructor', 'prototype', 'outcome_code'].includes(command[1])
      && ['Int', 'Bool', 'String'].includes(command[2]) && !declared.has(command[1])) {
      declared.set(command[1], command[2]); continue;
    }
    if (!Array.isArray(command) || command.length !== 2 || command[0] !== 'assert') throw new Error('Only complete assert expressions are supported.');
    assertions.push(command[1]);
  }
  if (!assertions.length || assertions.length > 30) throw new Error('An encoding needs bounded assertions.');
  const symbols = new Map();
  function visit(expression, expected = 'Bool') {
    if (!Array.isArray(expression)) {
      if (['true', 'false'].includes(expression) || numeric(expression) || /^"(?:[^"]|"")*"$/.test(expression)) return;
      if (!SYMBOL.test(expression) || ['constructor', 'prototype', 'outcome_code'].includes(expression) || expression.startsWith('portfolio_check_')) throw new Error('Unsupported symbol.');
      const prior = symbols.get(expression) ?? declared.get(expression);
      if (prior && prior !== expected) throw new Error('Ambiguous symbol type requires an explicit adapter.');
      symbols.set(expression, expected);
      return;
    }
    const [operator, ...args] = expression;
    if (!OPERATORS.has(operator) || args.length === 0 || args.length > 80) throw new Error('Unsupported expression operator.');
    const logical = ['and', 'or', 'not', '=>', 'xor'].includes(operator);
    if (operator === 'ite') {
      if (args.length !== 3) throw new Error('Invalid conditional.');
      visit(args[0], 'Bool'); visit(args[1], expected); visit(args[2], expected); return;
    }
    const equalityType = args.some((arg) => typeof arg === 'string' && (arg.startsWith('"') || declared.get(arg) === 'String')) ? 'String'
      : args.some((arg) => arg === 'true' || arg === 'false' || declared.get(arg) === 'Bool'
        || symbols.get(arg) === 'Bool' || Array.isArray(arg) && ['and', 'or', 'not', '=>', 'xor'].includes(arg[0])) ? 'Bool' : 'Int';
    const type = logical ? 'Bool' : ['=', 'distinct'].includes(operator) ? equalityType : 'Int';
    args.forEach((argument) => visit(argument, type));
  }
  assertions.forEach((expression) => visit(expression));
  if (symbols.size > 80) throw new Error('Too many required facts.');
  const print = (expression) => Array.isArray(expression) ? `(${expression.map(print).join(' ')})` : expression;
  return { expression: assertions.length === 1 ? print(assertions[0]) : `(and ${assertions.map(print).join(' ')})`,
    requiredFacts: [...symbols.entries()].map(([name, type]) => ({ name, type })).sort((a, b) => a.name.localeCompare(b.name)) };
}

export function portfolioFactDeclarations(encodings, facts) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) throw new Error('Facts must be an object.');
  const required = new Map();
  const inspected = encodings.map((rule) => inspectPortfolioExpression(rule.z3Logic));
  for (const item of inspected) for (const field of item.requiredFacts) {
    if (required.has(field.name) && required.get(field.name) !== field.type) throw new Error('Conflicting fact types need separate evaluations.');
    required.set(field.name, field.type);
  }
  if (Object.keys(facts).length !== required.size || Object.keys(facts).some((key) => !required.has(key))) throw new Error('Provide exactly the required facts.');
  const lines = [];
  for (const [name, type] of required) {
    const value = facts[name];
    if (!validPortfolioFact(name, type, value)) throw new Error(`Invalid ${name}.`);
    const literal = type === 'String' ? `"${value.replaceAll('"', '""')}"` : String(value);
    lines.push(`(declare-const ${name} ${type})`, `(assert (= ${name} ${literal}))`);
  }
  return { inspected, declarations: lines.join('\n') };
}

export function compilePortfolio({ c, solver, values, facts, rules }) {
  if (!Array.isArray(rules.encodings) || !rules.encodings.length || rules.encodings.length > 30) throw new Error('Choose a bounded rule package.');
  const { inspected, declarations } = portfolioFactDeclarations(rules.encodings, facts.values);
  const outputs = [];
  const lines = [declarations];
  inspected.forEach((item, index) => {
    const name = `portfolio_check_${index}`;
    outputs.push(name);
    lines.push(`(declare-const ${name} Int)`, `(assert (= ${name} (ite ${item.expression} 1 0)))`);
    values[name] = c.Int.const(name);
  });
  lines.push('(declare-const outcome_code Int)',
    `(assert (= outcome_code (ite (and ${outputs.map((name) => `(= ${name} 1)`).join(' ')}) 0 1)))`);
  values.outcome_code = c.Int.const('outcome_code');
  solver.fromString(lines.join('\n'));
}
