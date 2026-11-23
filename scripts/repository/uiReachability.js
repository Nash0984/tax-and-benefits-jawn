import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { parse } from 'acorn';
import { transformSync } from 'esbuild';

const javascript = new Set(['.js', '.jsx', '.mjs']);
export async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === 'auth-build' || entry.isSymbolicLink()) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else files.push(path);
  }
  return files;
}
function children(node, visit) {
  for (const [key, value] of Object.entries(node)) {
    if (Array.isArray(value)) value.forEach((child) => {
      if (child?.type) visit(child, node, key);
    });
    else if (value?.type) visit(value, node, key);
  }
}
function reference(node, parent, key) {
  if (node.type !== 'Identifier' || !parent) return false;
  if (/^Import|^Export.*Specifier/.test(parent.type)) return false;
  if (parent.type === 'ExportDefaultDeclaration') return false;
  if (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) return false;
  if ((parent.type === 'Property' || parent.type === 'MethodDefinition') && key === 'key' && !parent.computed) return false;
  if ((/Function/.test(parent.type) && (key === 'id' || key === 'params'))
    || (parent.type === 'VariableDeclarator' && key === 'id')) return false;
  return true;
}
function reachable(edges, roots) {
  const visited = new Set();
  const pending = [...roots];
  while (pending.length) {
    const id = pending.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    pending.push(...(edges.get(id) ?? []));
  }
  return visited;
}
export async function inspectUiReachability(root) {
  const files = [...await sourceFiles(join(root, 'public')), ...await sourceFiles(join(root, 'frontend'))];
  const sources = new Map(await Promise.all(files.filter((path) => javascript.has(extname(path)) || path.endsWith('.html'))
    .map(async (path) => [relative(root, path), await readFile(path, 'utf8')])));
  const pages = [...sources.keys()].filter((path) => path.endsWith('.html'));
  const edges = new Map(), navigation = new Map(), modules = new Map(), missing = [], dynamic = [];
  const connect = (graph, from, to) => {
    if (!graph.has(from)) graph.set(from, new Set());
    graph.get(from).add(to);
  };
  function local(from, specifier) {
    if (!specifier.startsWith('.') && !specifier.startsWith('/')) return null;
    if (specifier === '/auth-build/staff-auth.js') return 'frontend/staffAuth.jsx';
    const path = relative(root, specifier.startsWith('/') ? join(root, 'public', specifier.slice(1))
      : resolve(root, dirname(from), specifier.split(/[?#]/)[0]));
    return sources.has(path) ? path : null;
  }
  function existsOutsideUiGraph(from, specifier) {
    const clean = specifier.split(/[?#]/)[0];
    const absolutePath = clean.startsWith('/')
      ? resolve(root, 'public', clean.slice(1))
      : resolve(root, dirname(from), clean);
    const projectPath = relative(root, absolutePath);
    return projectPath !== '' && !projectPath.startsWith('..') && existsSync(absolutePath);
  }
  function pageTarget(from, value) {
    if (typeof value !== 'string' || /^(https?:|mailto:|tel:|#)/.test(value)) return null;
    const clean = value.split(/[?#]/)[0];
    if (['/', '/sign-in', '/sign-up', '/staff-access', '/setup.html', '/signin.html'].includes(clean)) {
      return 'public/staff-auth.html'; // Actual Clerk gateway precedence, not a second local-password entry.
    }
    if (['/programs', '/programs/'].includes(clean)) return 'public/programs/index.html';
    if (!clean.endsWith('.html')) return null;
    const path = clean.startsWith('/') ? `public${clean}` : relative(root, resolve(root, dirname(from), clean));
    return pages.includes(path) ? path : null;
  }
  for (const [file, source] of sources) {
    if (file.endsWith('.html')) {
      for (const match of source.matchAll(/<(script|a)\b[^>]*?\b(src|href)\s*=\s*["']([^"']+)["']/gi)) {
        if (match[1].toLowerCase() === 'script') {
          const target = local(file, match[3]);
          if (target) connect(edges, file, target);
          else if (/^(\/|\.)/.test(match[3]) && !existsOutsideUiGraph(file, match[3])) {
            missing.push({ file, specifier: match[3] });
          }
        } else {
          const target = pageTarget(file, match[3]);
          if (target) connect(navigation, file, target);
        }
      }
      continue;
    }
    const code = file.endsWith('.jsx') ? transformSync(source, { loader: 'jsx', jsx: 'transform' }).code : source;
    const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
    const module = { file, ast, code, definitions: new Map(), exports: new Map(), imports: new Map(), references: [],
      dispatchTables: [], navigationControls: [], conditionalStates: [] };
    function collect(node, parent) {
      let name;
      if (node.type === 'FunctionDeclaration') name = node.id?.name;
      if (node.type === 'VariableDeclarator' && /^(ArrowFunctionExpression|FunctionExpression)$/.test(node.init?.type)) name = node.id.name;
      if (name) {
        const functionNode = node.type === 'VariableDeclarator' ? node.init : node;
        const id = `${file}#${name}@${node.start}`;
        module.definitions.set(id, { id, name, node: functionNode, line: node.loc.start.line,
          renderer: /render|step$|view$|panel$|section$|form$|card$|picker$/i.test(name)
            || /\bh\s*\(|\.createElement\s*\(|\.replaceChildren\s*\(|\.innerHTML\s*=/.test(code.slice(functionNode.start, functionNode.end)) });
        if (parent?.type === 'ExportNamedDeclaration') module.exports.set(name, name);
        if (parent?.type === 'ExportDefaultDeclaration') module.exports.set('default', name);
      }
      if (node.type === 'ExportDefaultDeclaration' && node.declaration.type === 'Identifier') module.exports.set('default', node.declaration.name);
      if (node.type === 'ExportNamedDeclaration') {
        for (const declaration of node.declaration?.declarations ?? []) {
          if (declaration.id.type === 'Identifier') module.exports.set(declaration.id.name, declaration.id.name);
        }
        for (const specifier of node.specifiers) module.exports.set(specifier.exported.name, specifier.local.name);
      }
      children(node, collect);
    }
    collect(ast, null);
    function scan(node, parent, key, owner = file) {
      const definition = [...module.definitions.values()].find((item) => item.node === node);
      if (definition) owner = definition.id;
      if (node.type === 'ImportDeclaration') {
        const target = local(file, node.source.value);
        if (target) {
          connect(edges, owner, target); // Imported modules execute even when a binding is unused.
          for (const item of node.specifiers) module.imports.set(item.local.name, {
            file: target, name: item.type === 'ImportDefaultSpecifier' ? 'default' : item.imported?.name, namespace: item.type === 'ImportNamespaceSpecifier',
          });
        } else if (/^(\.|\/)/.test(node.source.value)
          && javascript.has(extname(node.source.value))
          && !existsOutsideUiGraph(file, node.source.value)) {
          missing.push({ file, specifier: node.source.value });
        }
      }
      if (node.type === 'ImportExpression') {
        if (typeof node.source.value === 'string') {
          const target = local(file, node.source.value);
          if (target) connect(edges, owner, target);
          else if (!existsOutsideUiGraph(file, node.source.value)) {
            missing.push({ file, specifier: node.source.value });
          }
        } else dynamic.push({ file, line: node.loc.start.line, kind: 'computed import' });
      }
      const targetMember = node.type === 'CallExpression' ? node.callee
        : node.type === 'AssignmentExpression' ? node.left : null;
      if (targetMember?.type === 'MemberExpression'
        && ['href', 'assign', 'replace'].includes(targetMember.property?.name)) {
        const object = targetMember.object;
        const isLocation = object?.name === 'location'
          || (object?.type === 'MemberExpression' && object.property?.name === 'location');
        const destination = node.type === 'CallExpression' ? node.arguments[0] : node.right;
        if (isLocation && destination && destination.type !== 'Literal'
          && !(destination.type === 'TemplateLiteral' && pageTarget(file, destination.quasis[0]?.value.cooked))) {
          dynamic.push({ file, line: node.loc.start.line, kind: 'computed navigation; requires destination validation review' });
        }
      }
      if (reference(node, parent, key)) module.references.push({ owner, name: node.name });
      if (node.type === 'VariableDeclarator' && node.init?.type === 'ObjectExpression') {
        const branches = node.init.properties.filter((property) => property.type === 'Property'
          && property.value.type === 'Identifier' && [...module.definitions.values()]
            .some((item) => item.name === property.value.name && item.renderer))
          .map((property) => ({ key: property.key.name ?? property.key.value, renderer: property.value.name }));
        if (branches.length) module.dispatchTables.push({ variable: node.id.name, branches });
      }
      if (node.type === 'CallExpression' && node.callee.name === 'navButton'
        && node.arguments.length >= 2
        && node.arguments.slice(0, 2).every((argument) => typeof argument.value === 'string')) {
        module.navigationControls.push({ label: node.arguments[0].value, state: node.arguments[1].value });
      }
      if (node.type === 'BinaryExpression' && node.left.type === 'MemberExpression'
        && node.left.object.name === 'state' && ['view', 'step'].includes(node.left.property.name)
        && typeof node.right.value === 'string') {
        const item = { field: node.left.property.name, value: node.right.value };
        if (!module.conditionalStates.some((other) => other.field === item.field && other.value === item.value)) {
          module.conditionalStates.push(item);
        }
      }
      if (node.type === 'Literal' && typeof node.value === 'string') {
        const target = pageTarget(file, node.value);
        if (target) connect(navigation, owner, target);
      }
      if (node.type === 'TemplateLiteral' && node.quasis[0]?.value.cooked?.includes('.html')) {
        const target = pageTarget(file, node.quasis[0].value.cooked);
        if (target) connect(navigation, owner, target);
        else dynamic.push({ file, line: node.loc.start.line, kind: 'computed page URL' });
      }
      children(node, (child, nextParent, nextKey) => scan(child, nextParent, nextKey, owner));
    }
    scan(ast, null, null);
    modules.set(file, module);
  }
  for (const module of modules.values()) {
    for (const ref of module.references) {
      for (const definition of module.definitions.values()) if (definition.name === ref.name) connect(edges, ref.owner, definition.id);
      const imported = module.imports.get(ref.name);
      if (!imported) continue;
      const other = modules.get(imported.file);
      const name = other?.exports.get(imported.name);
      for (const definition of other?.definitions.values() ?? []) {
        if (imported.namespace || definition.name === name) connect(edges, ref.owner, definition.id);
      }
    }
  }
  const direct = reachable(edges, pages);
  const clerkShadowed = new Set(['public/setup.html', 'public/signin.html']);
  const activeClerk = reachable(edges, pages.filter((file) => !clerkShadowed.has(file)));
  const combined = new Map([...edges].map(([id, targets]) => [id, new Set(targets)]));
  for (const [from, targets] of navigation) for (const target of targets) connect(combined, from, target);
  const fromHome = reachable(combined, ['public/staff-auth.html']);
  const renderers = [...modules.values()].flatMap((module) => [...module.definitions.values()]
    .filter((item) => item.renderer).map(({ id, name, line }) => ({ file: module.file, name, line, referencedFromEntry: direct.has(id) })));
  return {
    scope: 'Current public/ and frontend/ source; generated Clerk bundle mapped to its build entry.',
    counts: { htmlEntries: pages.length, javascriptModules: modules.size, rendererCandidates: renderers.length },
    pages: pages.map((file) => ({ file, navigationReferencedFromHome: fromHome.has(file),
      clerkShadowed: clerkShadowed.has(file) })),
    disconnectedModules: [...modules.keys()].filter((file) => !direct.has(file)),
    inactiveInClerkModeModules: [...modules.keys()].filter((file) => direct.has(file) && !activeClerk.has(file)),
    unreferencedRendererCandidates: renderers.filter((item) => !item.referencedFromEntry),
    missingLocalScripts: missing, computedReferences: dynamic, renderers,
    workflowDispatches: [...modules.values()]
      .filter((module) => module.dispatchTables.length || module.navigationControls.length || module.conditionalStates.length)
      .map(({ file, dispatchTables, navigationControls, conditionalStates }) =>
        ({ file, dispatchTables, navigationControls, conditionalStates })),
    limitations: ['Static reference reachability is not proof that role, data or state conditions can be satisfied.',
      'Same-named local functions are conservatively linked; externally managed Clerk subflows require provider-level verification.',
      'JSX locations refer to transformed code; this is a conservative reference graph, not full JavaScript control-flow analysis.',
      'Navigation references include literal destination constants; they do not prove a visible or authorized link for every account.'],
  };
}
