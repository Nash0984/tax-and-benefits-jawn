import { readFileSync, writeFileSync } from 'node:fs';
// Sends each page's head, then the rest 400 ms later, so tests meet a half-loaded page every time.
const p = 'src/server/staticHandler.js'; const s = readFileSync(p, 'utf8'); const a = "    response.end(request.method === 'HEAD' ? undefined : content);\n";
if (!s.includes(a)) throw new Error('drip point missing');
writeFileSync(p, s.replace(a, `    const cut = type.startsWith('text/html') ? content.indexOf('<body') : -1;
    if (request.method === 'HEAD' || cut < 0) { response.end(request.method === 'HEAD' ? undefined : content); return; }
    response.write(content.subarray(0, content.indexOf('>', cut) + 1)); await new Promise((r) => setTimeout(r, 400)); response.end(content.subarray(content.indexOf('>', cut) + 1));
`));
