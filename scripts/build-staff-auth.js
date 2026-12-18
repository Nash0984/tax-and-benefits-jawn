import { build } from 'esbuild';
import { mkdirSync, rmSync } from 'node:fs';
import { buildUswdsAssets } from './build-uswds.js';

console.log(`Built official USWDS ${buildUswdsAssets()} assets.`);
const output = new URL('../public/auth-build/', import.meta.url);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
await build({
  entryPoints: { 'staff-auth': 'frontend/oidcAuth.jsx' },
  outdir: output.pathname,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    'import.meta.env.BASE_URL': JSON.stringify('/'),
  },
});
console.log('Built the OIDC authentication UI.');
