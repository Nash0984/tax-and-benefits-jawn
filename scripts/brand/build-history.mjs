// Index actual historical design exports; do not recreate or approve their designs.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, 'generated-artifacts/jawn-brand-kit');
// A fresh clone has no generated-artifacts folder (it is gitignored), and this is the first build step.
mkdirSync(out, { recursive: true });
const refs = resolve(root, 'docs/brand/source-exports');
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const documents = new Map();
for (const file of readdirSync(refs).filter(f => /^miro-(explicit-design-sources|design-batch-\d+)\.svg$/.test(f))) {
  const xml = readFileSync(resolve(refs, file), 'utf8');
  const pattern = /<g\b([^>]*data-type="html_content"[^>]*)><html-source><!\[CDATA\[([\s\S]*?)\]\]><\/html-source><\/g>/g;
  for (const [, attrs, html] of xml.matchAll(pattern)) {
    const id = attrs.match(/data-miro-id="([^"]+)"/)?.[1];
    const title = attrs.match(/data-title="([^"]+)"/)?.[1];
    if (!id || !title) throw new Error('Historical source lacks its stable identity.');
    documents.set(id, { id, title, html, sha256: createHash('sha256').update(html).digest('hex') });
  }
}
if (documents.size !== 25) throw new Error(`Expected 25 named historical source documents; found ${documents.size}.`);
const identity = JSON.parse(readFileSync(resolve(root, 'docs/brand/identity.json'), 'utf8'));
const records = [...documents.values()].map(({html, ...record}) => ({
  ...record, url: `https://miro.com/app/board/uXjVERXoLV0=/?moveToWidget=${record.id}`,
  status: 'historical-reference-not-approved',
}));
const historicalImage = readFileSync(resolve(refs, 'jawn-early-branding.png'));
writeFileSync(resolve(out, 'history-records.json'), JSON.stringify({
  schemaVersion: 1,
  scope: '25 actual HTML source exports: palette and one component sheet for each of 12 Miro systems, plus their comparison. Not every historical component or every connected project.',
  rendering: 'Offline gallery blocks scripts and remote resources. Original named fonts may render as system fallbacks; inspect source Miro widgets for intended font delivery.',
  documents: records,
  earlyLogoSheet: {
    url: 'https://drive.google.com/file/d/17YAnsClDhXk1vX_0rUnGZT1NRrpcpHDi/view',
    sha256: createHash('sha256').update(historicalImage).digest('hex'),
    status: 'three historical concepts, not adopted; historical acronym differs from current owner wording',
  },
}, null, 2) + '\n');
const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;
const panels = [...documents.values()].map(doc => {
  // The sandbox and CSP block scripts, remote resources, form submission and navigation.
  const safe = doc.html.replace(/<head[^>]*>/i, match => match + csp);
  if (!safe.includes(csp)) throw new Error('Historical document has no head.');
  return `<details><summary>${escape(doc.title)}</summary>
    <p><a href="https://miro.com/app/board/uXjVERXoLV0=/?moveToWidget=${doc.id}">Open original Miro source</a> · Historical draft, not an approved runtime screen.</p>
    <div class="viewport"><div class="scaled"><iframe loading="lazy" sandbox="" referrerpolicy="no-referrer" title="${escape(doc.title)}" srcdoc="${escape(safe)}"></iframe></div></div>
  </details>`;
}).join('\n');
const alternatives = identity.retainedAlternatives.map(item => `<li><strong>${escape(item.name)}</strong> · ${escape(item.primary)} — ${escape(item.reason)}</li>`).join('');
writeFileSync(resolve(out, 'history.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JAWN historical design review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f0f0f0;color:#1b1b1b;font:1rem/1.6 system-ui,sans-serif}main{max-width:78rem;margin:auto;padding:clamp(1rem,4vw,3rem)}h1{line-height:1.2}a{color:#005ea2}a:focus-visible,summary:focus-visible{outline:4px solid #0081a1;outline-offset:3px}details{background:white;border:1px solid #565c65;margin:1rem 0;padding:1rem}summary{cursor:pointer;font-weight:700;min-height:44px;display:list-item;padding:.5rem 0}img{max-width:100%;height:auto}.viewport{overflow:hidden;width:100%;height:var(--preview-height,360px)}.scaled{width:1280px;height:720px;transform:scale(var(--preview-scale,.5));transform-origin:top left}iframe{width:1280px;height:720px;border:0}.notice{border:1px solid #565c65;background:#fff;padding:1rem}code{overflow-wrap:anywhere}
</style></head><body><main>
<p>JAWN · Historical design review · Not approved</p><h1>Earlier work stays visible.</h1>
<p>This companion preserves references without superseding the current proposal. It contains actual exported palette and component sheets for all 12 design systems on the reference board, their comparison and the early three-concept logo sheet. It is not a claim to have reviewed every screen in every project.</p>
<p class="notice"><strong>Rendering boundary:</strong> Historical sheets below are sandboxed, offline references. Scripts and external resources are blocked; original fonts may use system fallbacks. Color/contrast claims inside the old sheets are historical assertions, not a new accessibility certification. Original-source links remain available.</p>
<p><a href="https://drive.google.com/file/d/1EnbDV1xhw_ivOldV4Q6lZmXhD_1hCx-b/view">Current interactive brand proposal</a> · See the package manifest for exact release date and hashes.</p>
<h2>Earlier logo concepts</h2><img src="data:image/png;base64,${historicalImage.toString('base64')}" alt="Three historical JAWN concepts: an upward navigation symbol in teal and navy, an interlinked diamond in green and gray, and a circular directional symbol in orange and blue.">
<p>The image uses “Joint Adaptive Welfare Navigation.” That is historical wording, not a replacement for the owner’s current “Joint Access Welfare Network.” These are existing concepts, not newly approved marks.</p>
<h2>Other existing brand directions</h2><ul>${alternatives}</ul>
<h2>Twelve systems, with their actual source sheets</h2>${panels}
</main><script>
function fit(){document.querySelectorAll('.viewport').forEach(el=>{const s=Math.min(1,el.clientWidth/1280);el.style.setProperty('--preview-scale',s);el.style.setProperty('--preview-height',(720*s)+'px')})}
new ResizeObserver(fit).observe(document.querySelector('main'));document.addEventListener('toggle',fit,true);fit();
</script></body></html>`);
console.log(`Indexed ${documents.size} actual historical sheets and the three-concept logo image.`);
