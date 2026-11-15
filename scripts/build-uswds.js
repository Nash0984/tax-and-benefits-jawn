import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Reproduce the official, locally served assets from the locked npm package. */
export function buildUswdsAssets(output = fileURLToPath(new URL('../public/uswds-build/', import.meta.url))) {
  const css = fileURLToPath(import.meta.resolve('@uswds/uswds/css/uswds.min.css'));
  const distribution = dirname(dirname(css));
  const packageRoot = dirname(distribution);
  const metadata = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  rmSync(output, { recursive: true, force: true });
  mkdirSync(join(output, 'css'), { recursive: true });
  cpSync(css, join(output, 'css/uswds.min.css'));
  cpSync(join(distribution, 'css/uswds.min.css.map'), join(output, 'css/uswds.min.css.map'));
  cpSync(join(distribution, 'fonts'), join(output, 'fonts'), { recursive: true });
  mkdirSync(join(output, 'img'), { recursive: true });
  for (const entry of readdirSync(join(distribution, 'img'), { withFileTypes: true })) {
    // The full Material Icons collection is not referenced by our components.
    if (entry.name === 'material-icons') continue;
    cpSync(join(distribution, 'img', entry.name), join(output, 'img', entry.name), { recursive: true });
  }
  cpSync(join(packageRoot, 'LICENSE.md'), join(output, 'LICENSE.txt'));
  cpSync(new URL('../docs/engineering/third-party-font-license.txt', import.meta.url), join(output, 'OFL-1.1.txt'));
  cpSync(new URL('../LICENSE', import.meta.url), join(output, 'APACHE-2.0.txt'));
  return metadata.version;
}
