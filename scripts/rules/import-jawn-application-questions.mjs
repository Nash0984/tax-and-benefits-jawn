import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'acorn';
import { transformSync } from 'esbuild';

const hash = (value) => createHash('sha256').update(value).digest('hex');

// Parse data declarations only. Never import or execute the donor's database seed.
export function extractApplicationQuestions(text, revision, audiences) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new TypeError('Provide the full source commit.');
  const javascript = transformSync(text, { loader: 'ts', format: 'esm' }).code;
  const tree = parse(javascript, { ecmaVersion: 'latest', sourceType: 'module' });
  const declarations = new Map(tree.body.filter((node) => node.type === 'VariableDeclaration')
    .flatMap((node) => node.declarations).map((node) => [node.id.name, node.init]));
  const visiting = new Set();
  function literal(node) {
    if (!node) throw new TypeError('An application question declaration is missing.');
    if (node.type === 'Literal') return node.value;
    if (node.type === 'Identifier') {
      if (visiting.has(node.name)) throw new TypeError('Application question declarations contain a cycle.');
      visiting.add(node.name);
      const value = literal(declarations.get(node.name));
      visiting.delete(node.name);
      return value;
    }
    if (node.type === 'ArrayExpression') return node.elements.map(literal);
    if (node.type === 'ObjectExpression') {
      const entries = node.properties.map((property) => {
        if (property.type !== 'Property' || property.computed || property.kind !== 'init'
          || property.method) throw new TypeError('Only literal question properties are supported.');
        return [property.key.name ?? property.key.value, literal(property.value)];
      });
      if (new Set(entries.map(([key]) => key)).size !== entries.length) throw new TypeError('Duplicate question properties.');
      return Object.fromEntries(entries);
    }
    if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'Literal'
      && typeof node.argument.value === 'number') return -node.argument.value;
    if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
    throw new TypeError(`Question data contains an unsupported expression: ${node.type}. Nothing was imported.`);
  }
  const sets = literal(declarations.get('ALL_VARIABLE_SETS'));
  if (!Array.isArray(sets) || sets.some((set) => !Array.isArray(set.variables))) {
    throw new TypeError('The source question sets are malformed.');
  }
  const records = sets.flatMap((set) => set.variables);
  const questions = records.filter((row) => row.isInputVariable && !row.isOutputVariable && !row.isThresholdVariable);
  const identities = new Set();
  for (const row of questions) {
    if (!row || ['variableKey', 'variableName', 'programCode', 'jurisdictionScope', 'regulatoryCitation']
      .some((key) => typeof row[key] !== 'string' || !row[key].trim())
      || !['integer', 'currency_cents', 'boolean'].includes(row.dataType)
      || !(row.unitLabel === null || typeof row.unitLabel === 'string')) {
      throw new TypeError('An input question is missing its scope, type, units, or source. Nothing was imported.');
    }
    if (identities.has(row.variableKey)) throw new TypeError(`Duplicate question source: ${row.variableKey}.`);
    identities.add(row.variableKey);
  }
  if (audiences && (audiences.schemaVersion !== 1 || audiences.reviewedSourceSha256 !== hash(text)
    || audiences.defaultAudience !== 'applicant_reported'
    || !Array.isArray(audiences.agencyPolicyInputs) || !Array.isArray(audiences.staffVerifiedInputs)
    || new Set([...audiences.agencyPolicyInputs, ...audiences.staffVerifiedInputs]).size
      !== audiences.agencyPolicyInputs.length + audiences.staffVerifiedInputs.length
    || [...audiences.agencyPolicyInputs, ...audiences.staffVerifiedInputs].some((id) => !identities.has(id)))) {
    throw new TypeError('Review the source question audiences before importing changed material. Nothing was imported.');
  }
  return {
    schemaVersion: 1,
    source: {
      repository: 'Nash0984/jawnarch', revision, sha256: hash(text),
      path: 'artifacts/jawn-iee/source/api/db/seeds/seedPolicyVariables.ts',
    },
    extraction: { sets: sets.length, records: records.length, questions: questions.length,
      nonQuestionRecords: records.length - questions.length },
    questions: questions.map((row) => ({
      ...row, recordHash: hash(JSON.stringify(row)),
      audience: !audiences ? 'needs_review'
        : audiences.agencyPolicyInputs.includes(row.variableKey) ? 'agency_policy'
          : audiences.staffVerifiedInputs.includes(row.variableKey) ? 'staff_verified' : audiences.defaultAudience,
    })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , sourceFile, revision, outputFile, audienceFile] = process.argv;
  if (!sourceFile || !revision || !outputFile || !audienceFile || process.argv.length !== 6) {
    throw new TypeError('Usage: node scripts/rules/import-jawn-application-questions.mjs SOURCE COMMIT OUTPUT AUDIENCES');
  }
  const release = extractApplicationQuestions(readFileSync(sourceFile, 'utf8'), revision,
    JSON.parse(readFileSync(audienceFile, 'utf8')));
  mkdirSync(dirname(outputFile), { recursive: true });
  writeFileSync(outputFile, `${JSON.stringify(release, null, 2)}\n`);
  console.log(`Imported ${release.questions.length} declared input questions; ${release.extraction.nonQuestionRecords} threshold/output records were not treated as questions.`);
}
