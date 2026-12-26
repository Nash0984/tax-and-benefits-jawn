// Preload with `node --import`. Waits of 30 seconds or more pass 1,000 times faster, so a
// test can watch hours of idle time in seconds. Shorter waits, such as timeouts, stay real.
const LONG_WAIT_MS = 30_000;
const SPEED = 1000;

function quicken(original) {
  const quick = (callback, delay, ...args) => (
    original(callback, delay >= LONG_WAIT_MS ? delay / SPEED : delay, ...args)
  );
  return Object.defineProperties(quick, Object.getOwnPropertyDescriptors(original));
}

globalThis.setTimeout = quicken(globalThis.setTimeout);
globalThis.setInterval = quicken(globalThis.setInterval);
