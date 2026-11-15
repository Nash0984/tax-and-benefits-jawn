import { build } from 'esbuild';
import { mkdirSync, rmSync } from 'node:fs';
import { buildUswdsAssets } from './build-uswds.js';

if (!process.env.VITE_CLERK_PUBLISHABLE_KEY) throw new Error('Provision Clerk before building the staff sign-in UI.');
console.log(`Built official USWDS ${buildUswdsAssets()} assets.`);
const output = new URL('../public/auth-build/', import.meta.url);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
await build({
  entryPoints: { 'staff-auth': 'frontend/staffAuth.jsx' },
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
    'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify(process.env.VITE_CLERK_PUBLISHABLE_KEY),
    'import.meta.env.VITE_CLERK_PROXY_URL': process.env.VITE_CLERK_PROXY_URL ? JSON.stringify(process.env.VITE_CLERK_PROXY_URL) : 'undefined',
  },
});
console.log('Built the staff authentication UI.');
