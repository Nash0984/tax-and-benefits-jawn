import { extname } from 'node:path';

export function matches(path, rule) {
  return (
    (rule.paths ?? []).includes(path) ||
    (rule.prefixes ?? []).some((prefix) => path.startsWith(prefix)) ||
    (rule.extensions ?? []).includes(extname(path))
  );
}

export function validatePolicy(policy) {
  if (policy.schemaVersion !== 1 || !policy.accountableOwner || !policy.policyDocument) {
    throw new Error('Invalid standards policy metadata');
  }
  const validators = new Set([
    'javascript',
    'babel',
    'json',
    'markdown',
    'html',
    'css',
    'toml',
    'shell',
    'csv',
    'text',
    'yaml',
    'png-header',
    'jpeg-header',
  ]);
  for (const group of ['types', 'purposes']) {
    if (!Array.isArray(policy[group]) || !policy[group].length) {
      throw new Error(`Missing ${group}`);
    }
    const ids = new Set();
    for (const rule of policy[group]) {
      if (!rule.id || ids.has(rule.id)) throw new Error(`Invalid or duplicate ${group} id`);
      ids.add(rule.id);
      const selectors = ['paths', 'prefixes', 'extensions'].flatMap((key) => rule[key] ?? []);
      if (!selectors.length || selectors.some((value) => typeof value !== 'string' || !value)) {
        throw new Error(`Missing selectors for ${rule.id}`);
      }
      if (group === 'types' && (!validators.has(rule.validator) || !rule.format)) {
        throw new Error(`Missing validator or formatting standard for ${rule.id}`);
      }
      if (group === 'purposes' && (!rule.responsibility || !rule.validation)) {
        throw new Error(`Missing responsibility or validation for ${rule.id}`);
      }
    }
  }
  if (!policy.strictFormatting?.reason) throw new Error('Missing formatting scope rationale');
}

export function classify(path, policy) {
  const types = policy.types.filter((rule) => matches(path, rule));
  if (types.length !== 1) throw new Error(`Expected one file type, found ${types.length}`);
  // Purpose precedence is intentional: generator-owned files precede broader directories.
  const purpose = policy.purposes.find((rule) => matches(path, rule));
  if (!purpose) throw new Error('No declared file purpose or maintenance responsibility');
  return { type: types[0], purpose, strictFormatting: matches(path, policy.strictFormatting) };
}
