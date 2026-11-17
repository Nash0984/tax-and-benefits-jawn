import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { PrivateTerminalPromptError, readHiddenLine } from '../scripts/privateTerminalPrompt.js';

function terminal() {
  const input = new PassThrough();
  input.isTTY = true;
  input.isRaw = false;
  input.setRawMode = (enabled) => { input.isRaw = enabled; };
  const output = {
    isTTY: true,
    text: '',
    write(value) { this.text += value; },
  };
  return { input, output };
}

test('hidden prompt reads a password without echoing its characters and restores terminal mode', async () => {
  const { input, output } = terminal();
  const pending = readHiddenLine('Password: ', { input, output });
  input.write('private-value\r');

  assert.equal(await pending, 'private-value');
  assert.equal(output.text, 'Password: \n');
  assert.equal(input.isRaw, false);
});

test('hidden prompt rejects non-terminal input before accepting a secret', async () => {
  const input = new PassThrough();
  input.isTTY = false;
  const output = { isTTY: false, write() {} };
  await assert.rejects(readHiddenLine('Password: ', { input, output }), PrivateTerminalPromptError);
});
