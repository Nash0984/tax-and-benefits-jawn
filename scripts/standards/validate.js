import { execFileSync } from 'node:child_process';
import { parse as parseJavaScript } from 'acorn';
import { parse as parseCsv } from 'csv-parse/sync';
import { parse as parseToml } from 'smol-toml';
import * as prettier from 'prettier';
import { validatePngHeader } from './validatePngHeader.js';
import { validateJpegHeader } from './validateJpegHeader.js';

export async function validateContent(bytes, path, classification, options) {
  const validator = classification.type.validator;
  if (validator === 'png-header') {
    validatePngHeader(bytes);
    return;
  }
  if (validator === 'jpeg-header') {
    validateJpegHeader(bytes);
    return;
  }

  const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (content.includes('\0')) throw new Error('NUL bytes are not allowed in tracked text');
  if (/^(?:<{7} |={7}$|>{7} )/m.test(content)) {
    throw new Error('Unresolved merge conflict marker');
  }
  if (validator === 'javascript') {
    parseJavaScript(content, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
  } else if (validator === 'json') {
    JSON.parse(content);
  } else if (validator === 'toml') {
    parseToml(content);
  } else if (validator === 'csv') {
    const rows = parseCsv(content, { bom: true, skip_empty_lines: true });
    if (!rows.length || new Set(rows[0]).size !== rows[0].length || rows[0].some((v) => !v)) {
      throw new Error('CSV requires nonempty, unique column headers');
    }
  } else if (validator === 'shell') {
    execFileSync('bash', ['-n'], { input: content, stdio: ['pipe', 'pipe', 'pipe'] });
  } else if (validator !== 'text') {
    await prettier.format(content, { ...options, parser: validator, filepath: path });
  }
  if (
    classification.strictFormatting &&
    !(await prettier.check(content, { ...options, filepath: path }))
  ) {
    throw new Error('Formatting differs from Prettier; format this file explicitly');
  }
}
