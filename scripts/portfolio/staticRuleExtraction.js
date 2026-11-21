import { parse } from 'acorn';
import { transform } from 'esbuild';

// Parse source as data. Never import, eval, or run a sibling repository's code.
export async function extractStaticRules(source, filename, inheritedConstants = {}, projections = {}) {
  const { code } = await transform(source, { loader: 'ts', sourcefile: filename, format: 'esm', target: 'es2022' });
  const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
  const constants = { ...inheritedConstants };
  const unresolved = [];
  const rules = [];
  for (const statement of ast.body) {
    if (statement.type !== 'ImportDeclaration') continue;
    for (const binding of statement.specifiers) {
      if (binding.type === 'ImportSpecifier' && Object.hasOwn(inheritedConstants, binding.imported.name)) {
        constants[binding.local.name] = inheritedConstants[binding.imported.name];
      }
    }
  }
  const value = (node) => {
    if (node.type === 'Literal') return node.value;
    if (node.type === 'Identifier' && Object.hasOwn(constants, node.name)) return constants[node.name];
    if (node.type === 'TemplateLiteral') {
      let text = node.quasis[0].value.cooked;
      node.expressions.forEach((expression, index) => {
        const part = value(expression);
        if (!['string', 'number', 'boolean'].includes(typeof part)) throw new Error('Non-primitive template value');
        text += String(part) + node.quasis[index + 1].value.cooked;
      });
      return text;
    }
    if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'Literal'
      && typeof node.argument.value === 'number') return -node.argument.value;
    if (node.type === 'BinaryExpression' && node.operator === '+') {
      const left = value(node.left); const right = value(node.right);
      if (['number', 'string'].includes(typeof left) && ['number', 'string'].includes(typeof right)) return left + right;
    }
    if (node.type === 'ArrayExpression') return node.elements.flatMap((element) => {
      if (element?.type !== 'SpreadElement') return [value(element)];
      const items = value(element.argument);
      if (!Array.isArray(items)) throw new Error('Only static array spreads are supported.');
      return items;
    });
    if (node.type === 'ObjectExpression') {
      const object = Object.create(null);
      for (const property of node.properties) {
        if (property.type !== 'Property' || property.computed || property.method || property.kind !== 'init') throw new Error('Non-static property');
        const key = property.key.name ?? property.key.value;
        if (['__proto__', 'constructor', 'prototype'].includes(key) || Object.hasOwn(object, key)) throw new Error('Unsafe or duplicate property');
        object[key] = value(property.value);
      }
      return object;
    }
    if (node.type === 'NewExpression' && node.callee.name === 'Date' && node.arguments.length === 1) {
      const raw = value(node.arguments[0]);
      if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) && Number.isFinite(Date.parse(raw))) return raw;
    }
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression'
      && !node.callee.computed && node.callee.property.name === 'join' && node.arguments.length <= 1) {
      const items = value(node.callee.object);
      const separator = node.arguments.length ? value(node.arguments[0]) : ',';
      if (Array.isArray(items) && items.every((item) => ['string', 'number', 'boolean'].includes(typeof item))
        && typeof separator === 'string' && separator.length <= 100) return items.join(separator);
    }
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && Object.hasOwn(projections, node.callee.name)) {
      return projections[node.callee.name](...node.arguments.map(value));
    }
    throw new Error(`Non-static ${node.type}${node.type === 'Identifier' ? ` ${node.name}` : ''}`);
  };
  for (const statement of ast.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type !== 'VariableDeclaration') continue;
    for (const item of declaration.declarations) {
      if (item.id.type !== 'Identifier' || !item.init) continue;
      try {
        const result = value(item.init);
        constants[item.id.name] = result;
        if (Array.isArray(result)) {
          for (const rule of result) {
            if (rule && typeof rule === 'object' && typeof rule.z3Logic === 'string' && typeof rule.id === 'string') {
              rules.push({ ...rule, sourceExport: item.id.name });
            }
          }
        } else if (result && typeof result === 'object' && typeof result.z3Logic === 'string' && typeof result.id === 'string') {
          rules.push({ ...result, sourceExport: item.id.name });
        }
      } catch (error) { unresolved.push({ exportName: item.id.name, reason: error.message }); }
    }
  }
  return { rules, constants, unresolved };
}
