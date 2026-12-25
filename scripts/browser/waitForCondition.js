import { setTimeout as delay } from 'node:timers/promises';

// Waits until an expression is true in the page. While a page is loading, an element the expression reads may not
// exist yet, so an error counts as "not yet". The last error is reported if the condition never becomes true.
export async function waitForCondition(evaluate, expression, { attempts = 100, label = expression } = {}) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      if (await evaluate(expression)) return;
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    await delay(50);
  }
  throw new Error(`UI condition timed out: ${label}${lastError ? ` (last error: ${lastError.message})` : ''}`);
}
