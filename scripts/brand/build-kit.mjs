// Build the review kit from workspace sources and installed USWDS. Not imported by the app.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const kit = JSON.parse(read('docs/brand/identity.json'));
const upstreamVersion = JSON.parse(read('node_modules/@uswds/uswds/package.json')).version;
if (upstreamVersion !== kit.uswdsVersion) throw new Error('Review the kit when the installed USWDS version changes.');
const components = JSON.parse(read('docs/brand/components.json'));
const out = resolve(root, 'generated-artifacts/jawn-brand-kit');
mkdirSync(out, { recursive: true });
const sourceExports = resolve(root, 'docs/brand/source-exports');
const outputReferences = resolve(out, 'references');
rmSync(outputReferences, { recursive: true, force: true });
cpSync(sourceExports, outputReferences, { recursive: true });
const historicalGallery = read('generated-artifacts/jawn-brand-kit/history.html');

function rgb(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Invalid color: ${hex}`);
  return hex.slice(1).match(/../g).map((n) => parseInt(n, 16) / 255);
}
const linear = (v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
function luminance(hex) {
  const c = rgb(hex).map(linear);
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}
function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
function oklch(hex) {
  const [r, g, b] = rgb(hex).map(linear);
  const l = Math.cbrt(0.4122214708*r + 0.5363325363*g + 0.0514459929*b);
  const m = Math.cbrt(0.2119034982*r + 0.6806995451*g + 0.1073969566*b);
  const s = Math.cbrt(0.0883024619*r + 0.2817188376*g + 0.6299787005*b);
  const L = 0.2104542553*l + 0.793617785*m - 0.0040720468*s;
  const a = 1.9779984951*l - 2.428592205*m + 0.4505937099*s;
  const bb = 0.0259040371*l + 0.7827717662*m - 0.808675766*s;
  return `oklch(${(L*100).toFixed(2)}% ${Math.hypot(a,bb).toFixed(4)} ${((Math.atan2(bb,a)*180/Math.PI+360)%360).toFixed(2)})`;
}
const color = (hex, description) => ({
  $type: 'color',
  $value: { colorSpace: 'srgb', components: rgb(hex), alpha: 1 },
  $description: description,
});
const dimension = (value, description) => ({
  $type: 'dimension', $value: { value, unit: 'rem' }, $description: description,
});
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const safeJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const neutral = ['#ffffff','#f0f0f0','#dfe1e2','#c6cace','#a9aeb1','#71767a','#565c65','#454545','#2d2e2f','#1b1b1b'];
const levels = ['50','100','200','300','400','500','600','700','800','900'];
const reports = [];
for (const direction of kit.directions) {
  const c = {
    action: direction.primary, actionHover: direction.hover, onAction: '#ffffff',
    accent: direction.accent, onAccent: direction.text,
    text: direction.text, muted: direction.muted, background: direction.background,
    surface: direction.surface, focus: kit.shared.focus, border: kit.shared.border,
    success: kit.shared.success, successBackground: kit.shared.successBackground,
    warning: kit.shared.warning, warningBackground: kit.shared.warningBackground,
    error: kit.shared.error, errorBackground: kit.shared.errorBackground,
    info: kit.shared.info, infoBackground: kit.shared.infoBackground,
  };
  const pairs = [
    ['body',c.text,c.surface,4.5], ['muted text',c.muted,c.background,4.5],
    ['button',c.onAction,c.action,4.5], ['button hover',c.onAction,c.actionHover,4.5],
    ['link',c.action,c.surface,4.5], ['accent text',c.onAccent,c.accent,4.5],
    ['focus on surface',c.focus,c.surface,3], ['focus on page',c.focus,c.background,3],
    ['control edge',c.border,c.surface,3], ['success',c.success,c.successBackground,4.5],
    ['warning',c.warning,c.warningBackground,4.5], ['error',c.error,c.errorBackground,4.5],
    ['information',c.info,c.infoBackground,4.5],
    ['dark header outer focus','#ffffff',c.action,3],
  ].map(([name,foreground,background,minimum]) => {
    const raw = contrast(foreground,background);
    return {name,foreground,background,minimum,ratio:Number(raw.toFixed(2)),pass:raw>=minimum};
  });
  if (pairs.some((pair) => !pair.pass)) throw new Error(`Contrast failure: ${direction.id}`);
  reports.push({direction:direction.id,pairs,colors:Object.fromEntries(Object.entries(c).map(([k,v])=>[k,{hex:v,oklch:oklch(v)}]))});
  const tokens = {
    $extensions: {'org.jawn.review': {status:kit.status,direction:direction.id,applied:false}},
    jawn: {
      color: Object.fromEntries(Object.entries(c).map(([key,value])=>[key,color(value,`Proposed ${key} role; not an application setting.`)])),
      neutral: Object.fromEntries(neutral.map((value,i)=>[levels[i],color(value,'Neutral ramp; role usage requires contrast checks.')])),
      font: {
        body: {$type:'fontFamily',$value:[direction.bodyFont,'system-ui','sans-serif']},
        heading: {$type:'fontFamily',$value:[direction.headingFont,'system-ui','serif']},
      },
      size: {
        body:dimension(kit.shared.fontSizeBodyRem,'Base reading and input size.'),
        supporting:dimension(kit.shared.fontSizeSupportingRem,'Short supporting text only.'),
        heading:dimension(kit.shared.fontSizeHeadingRem,'Page heading; responsive hierarchy still applies.'),
        target:dimension(kit.shared.touchTargetRem,'JAWN touch usability target.'),
        focus:dimension(kit.shared.focusWidthRem,'Visible focus ring width.'),
      },
      radius: {control:dimension(kit.shared.radiusControlRem,'Control radius.'),surface:dimension(kit.shared.radiusSurfaceRem,'Grouped content radius.')},
      space: Object.fromEntries(kit.shared.spacingRem.map((n,i)=>[`step${i+1}`,dimension(n,'Spacing scale.')])),
    },
  };
  writeFileSync(resolve(out,`${direction.id}.tokens.json`),json(tokens));
  const declarations = Object.entries(c).map(([key,value])=>`  --jawn-color-${key.replace(/[A-Z]/g,m=>'-'+m.toLowerCase())}: ${value};`);
  writeFileSync(resolve(out,`${direction.id}.css`),`/* Proposed review export; NOT imported by application. */\n[data-jawn-brand="${direction.id}"] {\n${declarations.join('\n')}\n}\n`);
  const tw = Object.fromEntries(Object.keys(c).map(key=>[key,`var(--jawn-color-${key.replace(/[A-Z]/g,m=>'-'+m.toLowerCase())})`]));
  writeFileSync(resolve(out,`${direction.id}.tailwind.mjs`),`// Portable color bridge; proposal only. No Tailwind dependency required.\nexport default ${json({theme:{extend:{colors:{jawn:tw}}}})};\n`);
}
writeFileSync(resolve(out,'contrast.json'),json({method:'WCAG relative luminance; raw ratios used before rounding',reports}));
const sourceFiles = ['identity.json','sources.json','components.json','README.md','guidelines.md','architecture.md','story.md','marketing.md','assets.md','civic-references.md','history.md','records.md'];
for (const file of sourceFiles) {
  writeFileSync(resolve(out,file),read(`docs/brand/${file}`));
}
let template = read('docs/brand/review.template.html');
template = template.replace('href="history.html"', `download="JAWN-Historical-Designs.html" href="data:text/html;base64,${Buffer.from(historicalGallery).toString('base64')}"`);
let uswds = read('node_modules/@uswds/uswds/dist/css/uswds.min.css')
  .replace(/@font-face\s*\{[^}]*\}/g,'')
  .replace(/\/\*# sourceMappingURL=.*?\*\//g,'');
// No external asset requests are needed by these specimens.
uswds = uswds.replace(/url\([^)]*\)/g,'none');
const fontPaths = [
  ['JAWN Public Sans','public-sans/PublicSans-Regular.woff2',400],
  ['JAWN Public Sans','public-sans/PublicSans-Bold.woff2',700],
  ['JAWN Source Sans','source-sans-pro/sourcesanspro-regular-webfont.woff2',400],
  ['JAWN Source Sans','source-sans-pro/sourcesanspro-bold-webfont.woff2',700],
  ['JAWN Merriweather','merriweather/Latin-Merriweather-Regular.woff2',400],
  ['JAWN Merriweather','merriweather/Latin-Merriweather-Bold.woff2',700],
];
const fontCss = fontPaths.map(([family,path,weight])=>{
  const data=readFileSync(resolve(root,'node_modules/@uswds/uswds/dist/fonts',path)).toString('base64');
  const aliases = {'JAWN Public Sans':'Public Sans Web','JAWN Source Sans':'Source Sans Pro Web','JAWN Merriweather':'Merriweather Web'};
  return [family,aliases[family]].map(name=>`@font-face{font-family:"${name}";font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format("woff2")}`).join('\n');
}).join('\n');
for (const [key,value] of Object.entries({
  __USWDS_CSS__:uswds,__FONT_CSS__:fontCss,__KIT_JSON__:safeJson(kit),
  __COMPONENTS_JSON__:safeJson(components),__CONTRAST_JSON__:safeJson(reports),
})) {
  if (template.split(key).length !== 2) throw new Error(`Expected one ${key}`);
  template=template.replace(key,()=>value);
}
for (const file of sourceFiles) {
  const content = read(`docs/brand/${file}`);
  const type = file.endsWith('.json') ? 'application/json' : 'text/markdown';
  const href = `data:${type};base64,${Buffer.from(content).toString('base64')}`;
  template = template.replaceAll(`href="${file}"`,`download="${file}" href="${href}"`);
}
const notices = [
  read('node_modules/@uswds/uswds/LICENSE.md'),
  read('docs/engineering/third-party-font-license.txt'),
].join('\n\n');
writeFileSync(resolve(out,'THIRD-PARTY-NOTICES.txt'),notices);
const escapedNotices = notices.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
template = template.replace('</body>',`<details style="max-width:72rem;margin:2rem auto;padding:1rem"><summary>USWDS and embedded font license notices</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapedNotices}</pre></details></body>`);
writeFileSync(resolve(out,'review.html'),template);
console.log(`Built three proposed directions; ${reports.reduce((n,r)=>n+r.pairs.length,0)} contrast pairs passed. Application untouched.`);
