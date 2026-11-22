// Split the bounded SMT-style command streams without treating parentheses or
// semicolons inside string literals as syntax. No quoted symbols are supported
// by this offline profile; the portfolio compiler emits simple fact symbols.
export function smtCommands(source) {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(source)) throw new Error('Unsupported SMT command syntax.');
  const token = /[ \t\r\n]+|;[^\r\n]*|"(?:[^"\x00-\x1f]|"")*"|[()]|[^\s();|"\\]+/uy;
  const commands = [];
  let depth = 0;
  let start = 0;
  let name;
  while (token.lastIndex < source.length) {
    const match = token.exec(source);
    if (!match) throw new Error('Unsupported SMT command syntax.');
    const part = match[0];
    if (part.startsWith(';') || /^[ \t\r\n]/.test(part)) continue;
    if (depth === 1 && name === undefined) {
      if (!/^[a-z][a-z-]*$/.test(part)) throw new Error('Invalid SMT command name.');
      name = part;
      continue;
    }
    if (part === '(') {
      if (depth === 0) start = match.index;
      if (++depth > 256) throw new Error('SMT command nesting limit exceeded.');
    } else if (part === ')' && depth > 0) {
      if (--depth === 0) {
        commands.push({ name, start, text: source.slice(start, token.lastIndex) });
        name = undefined;
      }
    } else if (depth < 1) {
      throw new Error('Unexpected data outside an SMT command.');
    }
  }
  if (depth !== 0 || !commands.length) throw new Error('Missing or incomplete SMT commands.');
  return commands;
}
