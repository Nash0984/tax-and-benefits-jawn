import { execFileSync } from 'node:child_process';
import { readFileSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { classify, validatePolicy } from './policy.js';
import { validateContent } from './validate.js';

export async function inspectFiles(root) {
  const policy = JSON.parse(readFileSync(resolve(root, 'config/file-standards.json'), 'utf8'));
  validatePolicy(policy);
  const options = JSON.parse(readFileSync(resolve(root, '.prettierrc.json'), 'utf8'));
  const paths = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
  const files = [];
  for (const path of paths) {
    const entry = { path, errors: [] };
    try {
      const classification = classify(path, policy);
      Object.assign(entry, {
        type: classification.type.id,
        purpose: classification.purpose.id,
        accountableOwner: policy.accountableOwner,
        responsibility: classification.purpose.responsibility,
        validation: classification.purpose.validation,
        formatting: classification.type.format,
        strictFormatting: classification.strictFormatting,
      });
      const absolute = resolve(root, path);
      let metadata;
      try {
        metadata = lstatSync(absolute);
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      if (!metadata.isFile())
        throw new Error('Non-regular tracked file needs an explicit standard');
      await validateContent(readFileSync(absolute), path, classification, options);
    } catch (error) {
      // Do not echo parser messages: they may contain file content or secret values.
      entry.errors.push(
        error instanceof SyntaxError
          ? 'Syntax validation failed'
          : error.message.startsWith('Expected one file type') ||
              error.message.startsWith('No declared') ||
              error.message.startsWith('Formatting differs') ||
              error.message.startsWith('Non-regular')
            ? error.message
            : 'Content validation failed; inspect locally with the declared validator',
      );
    }
    files.push(entry);
  }
  return {
    schemaVersion: 1,
    policy: 'config/file-standards.json',
    total: files.length,
    failed: files.filter((file) => file.errors.length).length,
    limitations: [
      'Checks tracked working-tree files, including dotfiles, without writing them. Stage new files before checking.',
      'Parser checks and declared ownership do not prove correctness, security, usability or legal validity.',
      'Existing formatting is governed by type-specific preservation rules, not uniform Prettier formatting.',
      'Semantic policy, API, browser and dependency validation use the separate commands documented for each purpose.',
    ],
    files,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.some((arg) => arg !== '--json') || args.length > 1)
      throw new Error('Invalid arguments');
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    const report = await inspectFiles(root);
    if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(`Tracked-file standards: ${report.total} files; ${report.failed} failures.`);
      for (const file of report.files.filter((file) => file.errors.length)) {
        console.error(`${JSON.stringify(file.path)}: ${file.errors.join('; ')}`);
      }
    }
    process.exitCode = report.failed ? 1 : 0;
  } catch {
    console.error('Standards inspection failed. Check arguments, Git, and policy configuration.');
    process.exitCode = 2;
  }
}
