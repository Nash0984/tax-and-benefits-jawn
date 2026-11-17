import { emitKeypressEvents } from 'node:readline';

export class PrivateTerminalPromptError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PrivateTerminalPromptError';
  }
}

export function readHiddenLine(prompt, { input = process.stdin, output = process.stdout } = {}) {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') {
    return Promise.reject(new PrivateTerminalPromptError(
      'Enter passwords only in a private interactive Shell; piped and redirected input is refused.',
    ));
  }

  emitKeypressEvents(input);
  const previousRawMode = Boolean(input.isRaw);
  return new Promise((resolve, reject) => {
    let value = '';
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      input.removeListener('keypress', onKeypress);
      input.setRawMode(previousRawMode);
      input.pause();
      output.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onKeypress = (character, key = {}) => {
      if (key.ctrl && (key.name === 'c' || character === '\u0003')) {
        finish(new PrivateTerminalPromptError('Password entry cancelled; no account changes were made.'));
      } else if (key.name === 'return' || key.name === 'enter') {
        finish();
      } else if (key.name === 'backspace') {
        value = Array.from(value).slice(0, -1).join('');
      } else if (character && !key.ctrl && !key.meta && !/[\u0000-\u001f\u007f]/u.test(character)) {
        value += character;
      }
    };

    try {
      input.setRawMode(true);
      input.resume();
      input.on('keypress', onKeypress);
      output.write(prompt);
    } catch (error) {
      input.setRawMode(previousRawMode);
      reject(error);
    }
  });
}
