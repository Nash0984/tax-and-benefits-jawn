import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

// Names a Chromium based browser goes by on common systems, in the order to try them.
const BROWSER_NAMES = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'];

function onPath(name, searchPath) {
  for (const directory of searchPath.split(delimiter).filter(Boolean)) {
    try {
      accessSync(join(directory, name), constants.X_OK);
      return join(directory, name);
    } catch { /* not in this directory */ }
  }
  return null;
}

// CHROMIUM_PATH wins. Otherwise the first browser name found on PATH is used, and
// 'chromium' is the last resort so a missing browser reports that name in its error.
export function chromiumPath(env = process.env) {
  if (env.CHROMIUM_PATH) return env.CHROMIUM_PATH;
  for (const name of BROWSER_NAMES) {
    const found = onPath(name, env.PATH || '');
    if (found) return found;
  }
  return 'chromium';
}
