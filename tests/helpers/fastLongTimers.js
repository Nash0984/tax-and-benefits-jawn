// Preload with `node --import`. Long waits pass 1,000 times faster, so a test can watch
// hours of idle time in seconds. One-time waits under 30 seconds, such as timeouts, stay
// real. Repeating timers speed up from one second, so a frequent poll cannot hide.
const SPEED = 1000;

function quicken(original, longWaitMs) {
  const quick = (callback, delay, ...args) => (
    original(callback, delay >= longWaitMs ? delay / SPEED : delay, ...args)
  );
  return Object.defineProperties(quick, Object.getOwnPropertyDescriptors(original));
}

globalThis.setTimeout = quicken(globalThis.setTimeout, 30_000);
globalThis.setInterval = quicken(globalThis.setInterval, 1000);
