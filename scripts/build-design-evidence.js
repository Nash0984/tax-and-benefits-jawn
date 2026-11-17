// Generate a self-contained review gallery and contact sheets from actual browser captures.
import { readFile, writeFile, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const folder = 'generated-artifacts';
const manifest = JSON.parse(await readFile('config/ui-screens.json', 'utf8'));
const labels = ['Public benefits home', 'Agency selection', 'Platform administrator access',
  'Clerk sign-in', 'Clerk sign-up', 'Your applications', 'Your account',
  'Staff access', 'Clerk owner setup', 'Not-found state',
  'Public directory', 'Applicant access', 'Resident consent', 'Partner evidence',
  'Cited rules', 'Jurisdiction rules', 'Local staff sign-in', 'Local owner setup', 'Caseworker review',
  'Partner review', 'Staff management', 'Agency AI settings', 'SNAP policy control', 'Program policy',
  'Program cases', 'Contact center', 'Owner access / restricted state'];
const entries = manifest.screens.map((screen, index) => ({
  ...screen, label: labels[index],
  desktop: `${folder}/design-${screen.id}-1280.jpg`,
  phone: `${folder}/design-${screen.id}-390.jpg`,
  detail: `${folder}/design-${screen.id}-bottom.jpg`,
  context: screen.server === 'auth' ? 'Live anonymous screen' : 'Isolated synthetic test',
}));
entries.push({ id: 'owner-console', label: 'Authenticated owner console', context: 'Isolated synthetic owner',
  desktop: `${folder}/platform-owner-shell-1280.jpg`, phone: `${folder}/platform-owner-shell-390.jpg`,
  detail: `${folder}/platform-owner-console.jpg` });
const comparisonSheetCount = Math.ceil(entries.length / 6);
const publicHtmlScreenCount = new Set(manifest.screens
  .filter((screen) => screen.source.startsWith('public/')).map((screen) => screen.source)).size;
const escape = (value) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const cards = [];
for (const entry of entries) {
  const images = [];
  for (const [view, path] of [['desktop', entry.desktop], ['phone', entry.phone], ['detail', entry.detail]]) {
    await access(path); // Fail rather than silently substituting an unreviewed screen.
    const data = (await readFile(path)).toString('base64');
    images.push(`<button class="capture ${view}" data-view="${view}" aria-label="Enlarge ${escape(entry.label)} ${view} view"><img loading="lazy" src="data:image/jpeg;base64,${data}" alt="${escape(entry.label)} — ${view} browser capture"></button>`);
  }
  cards.push(`<article><h2>${escape(entry.label)}</h2><p>${escape(entry.context)} · ${escape(entry.path || 'Platform-owner workflow')}</p>${images.join('')}</article>`);
}
await writeFile(`${folder}/design-browser-gallery.html`, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>All-screen browser comparison</title>
 <style>
*{box-sizing:border-box}body{margin:0;padding:24px;background:#edf2ee;color:#253630;font:16px/1.5 system-ui,sans-serif}h1,h2{font-family:Georgia,serif;font-weight:500}h1{font-size:32px;margin:0}header{max-width:1100px;margin:0 auto 24px}nav{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0}button{font:inherit;color:inherit;cursor:pointer;border:1px solid #758a7e;border-radius:7px;background:#fbfcf8;padding:9px 15px;min-height:44px}button[aria-pressed=true]{background:#276253;color:white}:focus-visible{outline:3px solid #165f82;outline-offset:3px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:24px}article{background:#fbfcf8;border:1px solid #d5dfd9;border-radius:9px;padding:16px;min-width:0}h2{font-size:23px;margin:0}article p{font-size:13px;color:#586c63;margin:6px 0 14px}.capture{display:block;width:100%;padding:0;overflow:hidden}.capture img{display:block;width:100%;height:auto}.capture.phone,.capture.detail{display:none}body[data-view=phone] .capture.desktop,body[data-view=detail] .capture.desktop{display:none}body[data-view=phone] .capture.phone,body[data-view=detail] .capture.detail{display:block}.capture.phone{max-width:390px;margin:auto}dialog{max-width:98vw;max-height:98vh;padding:15px;border:1px solid #758a7e;border-radius:9px}dialog::backdrop{background:#172b24d9}dialog img{display:block;max-width:100%;height:auto;margin-top:12px}dialog button{position:sticky;top:0}small{display:block;margin-top:12px}
 </style><body data-view="desktop"><header><h1>Actual screens, side by side</h1><p>All ${publicHtmlScreenCount} maintained HTML screens across ${manifest.screens.length} route variants, plus the authenticated owner console. These are browser screenshots, not design mockups.</p><p>Agency colors intentionally vary with the configured white-label theme. Compare the shared headers, typography, controls, surfaces and responsive behavior. The public directory uses existing jurisdiction filters; browsing does not switch agency access.</p><p><strong>Verification boundary:</strong> live Clerk forms were viewed anonymously; signed-in workflows used isolated synthetic identities and records. This is not a claim that every possible UI state or live identity-provider login was tested.</p><nav aria-label="Screenshot size"><button data-choice="desktop" aria-pressed="true">Desktop · 1280px</button><button data-choice="phone" aria-pressed="false">Phone · 390px</button><button data-choice="detail" aria-pressed="false">Lower page / details</button></nav><small>Click any capture to enlarge it. Press Escape to close.</small></header><main class="grid">${cards.join('')}</main><dialog aria-label="Enlarged browser capture"><button id="close">Close capture</button><img id="large" alt=""></dialog><script>
const dialog=document.querySelector('dialog');document.querySelectorAll('[data-choice]').forEach(button=>button.addEventListener('click',()=>{document.body.dataset.view=button.dataset.choice;document.querySelectorAll('[data-choice]').forEach(other=>other.setAttribute('aria-pressed',String(other===button)))}));document.querySelectorAll('.capture').forEach(button=>button.addEventListener('click',()=>{const source=button.querySelector('img');const image=document.querySelector('#large');image.src=source.src;image.alt=source.alt;dialog.showModal()}));document.querySelector('#close').addEventListener('click',()=>dialog.close());
</script></body></html>`);

function sheet(items, name, phone = false) {
  const tiles = [];
  for (const [index, entry] of items.entries()) {
    const path = `${folder}/${name}-tile-${index}.jpg`;
    const size = phone ? '320x739' : '600x422';
    const result = spawnSync('magick', [phone ? entry.phone : entry.desktop, '-resize', size,
      '-background', '#fbfcf8', '-gravity', 'center', '-extent', size, '-gravity', 'north',
      '-splice', '0x48', '-fill', '#253630', '-font', 'DejaVu-Sans', '-pointsize', '15',
      '-annotate', '+0+7', entry.label, '-pointsize', '10', '-annotate', '+0+29', entry.context, path]);
    if (result.status !== 0) throw new Error(result.stderr.toString());
    tiles.push(path);
  }
  const montage = spawnSync('magick', ['montage', '-font', 'DejaVu-Sans', ...tiles, '-tile', phone ? '3x2' : '2x3',
    '-geometry', '+8+8', '-background', '#edf2ee', `${folder}/${name}.jpg`]);
  if (montage.status !== 0) throw new Error(montage.stderr.toString());
}
for (let index = 0; index < Math.ceil(entries.length / 6); index++) {
  const group = entries.slice(index * 6, index * 6 + 6);
  sheet(group, `design-comparison-${index + 1}`);
  sheet(group, `design-phone-review-${index + 1}`, true);
}
sheet(['program-directory', 'applicant', 'partner', 'caseworker', 'staff-management', 'owner-console']
  .map((id) => entries.find((entry) => entry.id === id)), 'design-mobile-comparison', true);
console.log(`Created a self-contained ${entries.length}-screen gallery, ${comparisonSheetCount} desktop sheets, ${comparisonSheetCount} full-coverage phone sheets, and one phone summary.`);
