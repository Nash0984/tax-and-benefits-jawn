// Build a temporary owner-review surface without changing the proposed release.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const currentKit = JSON.parse(readFileSync(resolve(root, 'docs/brand/identity.json'), 'utf8'));
const expansion = JSON.parse(readFileSync(resolve(root, 'docs/brand/expanded-directions.json'), 'utf8'));
const picker = readFileSync(resolve(root, 'docs/brand/expanded-picker.html'), 'utf8');
const template = readFileSync(resolve(root, 'generated-artifacts/jawn-brand-kit/review.html'), 'utf8');
const historyHtml = readFileSync(resolve(root, 'generated-artifacts/jawn-brand-kit/history.html'), 'utf8');
const history = JSON.parse(readFileSync(resolve(root, 'generated-artifacts/jawn-brand-kit/history-records.json'), 'utf8'));
const sources = JSON.parse(readFileSync(resolve(root, 'docs/brand/sources.json'), 'utf8'));
const civicTechEvidence = expansion.civicTechEvidence;
const revisions = new Map(sources.repositories.map((item) => [item.name, item.revision]));
const directionSourceMap = new Map();
for (const item of expansion.additionalDirections) {
  if (directionSourceMap.has(item.id) || currentKit.directions.some((existing) => existing.id === item.id)) {
    throw new Error(`Duplicate brand direction id: ${item.id}`);
  }
  directionSourceMap.set(item.id, item.sources);
}
const directions = [
  ...currentKit.directions.map((item) => ({ ...item, proposalState: 'in-current-review' })),
  ...expansion.additionalDirections.map((item) => ({
    ...item,
    text: item.text || '#1b1b1b',
    muted: item.muted || '#454545',
    background: item.background || '#f0f0f0',
    surface: item.surface || '#ffffff',
    proposalState: 'historical-or-existing-source',
  })),
];
const kit = {
  ...currentKit,
  directions,
};
const paletteRecord = history.documents.find((item) => item.title === 'JAWN Design System: color tokens 1');
const qcPaletteRecord = history.documents.find((item) => item.title === 'QC Design System: color tokens 1');
const historicalRecords = (prefix) => history.documents.filter((item) => item.title.startsWith(prefix));
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const safeJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const dataHref = (content, type = 'text/plain;charset=utf-8') =>
  `data:${type};base64,${Buffer.from(content).toString('base64')}`;
const pinnedRepoUrl = (repository, path) => {
  const revision = revisions.get(repository);
  if (!revision) throw new Error(`No recorded source revision for ${repository}`);
  return `https://github.com/Nash0984/${repository}/blob/${revision}/${path}`;
};
const links = (items) => items.map(([label, url]) =>
  `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`).join(' · ');
const miroLinks = (title) => historicalRecords(title).map((record) => [record.title, record.url]);
const sourceItems = new Map([
  ['current-runtime', [
    ['Current shared styles', dataHref(readFileSync(resolve(root, 'public/styles.css')))],
    ['Public-page styles', dataHref(readFileSync(resolve(root, 'public/home.css')))],
    ['Existing wordmark SVG', dataHref(readFileSync(resolve(root, 'public/logo.svg')), 'image/svg+xml')],
  ]],
  ['shared-draft', [
    ['Current proposed identity source', dataHref(readFileSync(resolve(root, 'docs/brand/identity.json')), 'application/json')],
  ]],
  ['jawn-base', paletteRecord ? [[paletteRecord.title, paletteRecord.url], ...miroLinks('JAWN Design System: components')] : []],
  ['qc-base', qcPaletteRecord ? [[qcPaletteRecord.title, qcPaletteRecord.url], ...miroLinks('QC Design System: components')] : []],
  ['drive-layers', [['JAWN identity layers and typography', 'https://drive.google.com/file/d/1QEt0HfxvMl8ijlpJkdMjoiQ-jNFtNuLI/view']]],
  ['drive-surfaces', [['JAWN design surfaces review', 'https://drive.google.com/file/d/10voApFjFhkcNXpiNug676vxuSS_wq1-W/view']]],
  ['drive-roadmap', [['JAWN and QC design systems roadmap', 'https://drive.google.com/file/d/1fAgOl-Rhwxb489tti65ceyRE99jaH3mr/view']]],
  ['portal-directions', [['JAWN benefits portal direction source', pinnedRepoUrl('jawnarch', 'artifacts/jawn-benefits-portal/source/styles/brand-tokens.css')],
    ['JAWN direction comparison component', pinnedRepoUrl('jawnarch', 'artifacts/jawn-benefits-portal/source/pages/admin/brand/ColorTypography.tsx')]],
  ],
  ['drive-brand-css', [['Earlier JAWN direction styles', 'https://drive.google.com/file/d/192z_nvuv7-YWZIiWrZ5czfLif_lgOgp4/view']]],
  ['canvas-editorial', [['JAWN Canvas color and type mockup source', pinnedRepoUrl('jawnarch', 'artifacts/jawn-canvas/source/components/mockups/brand-color-type/ColorTypographyAlt.tsx')]],
  ],
  ['qc-meridian', [['QC navy and amber style source', pinnedRepoUrl('jawnarch', 'artifacts/jawn-quality-control/source/tokens/meridian-brand.css')]],
  ],
  ['uswds-theme', [['USWDS theme source in JAWN’s applied policy systems', pinnedRepoUrl('apsllccode', 'artifacts/applied-policy-systems/src/styles/uswds-theme.scss')]],
  ],
  ['qc-casework-dense', miroLinks('QC Casework Dense: color tokens')],
  ['qc-civic-clear', miroLinks('QC Civic Clear: color tokens')],
  ['qc-dignity-serif', miroLinks('QC Dignity Serif: color tokens')],
  ['qc-federal-navy', miroLinks('QC Federal Navy: color tokens')],
  ['qc-field-mobile', miroLinks('QC Field Mobile: color tokens')],
  ['qc-high-contrast', miroLinks('QC High Contrast: color tokens')],
  ['qc-ledger', miroLinks('QC Ledger: color tokens')],
  ['qc-plainsight', miroLinks('QC Plainsight: color tokens')],
  ['qc-role-spectrum', miroLinks('QC Role Spectrum: color tokens')],
  ['qc-triage', miroLinks('QC Triage: color tokens')],
]);
const directionsJson = JSON.parse(readFileSync(resolve(root, 'docs/brand/expanded-directions.json'), 'utf8'));
const contrastRatio = (foreground, background) => {
  const luminance = (hex) => {
    const rgb = hex.slice(1).match(/../g).map((value) => parseInt(value, 16) / 255)
      .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  const [low, high] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};
const reports = directions.map((item) => {
  const background = item.background || '#f0f0f0';
  const surface = item.surface || '#ffffff';
  const text = item.text || '#1b1b1b';
  const muted = item.muted || '#454545';
  const tests = [
    ['body text', text, background, 4.5],
    ['button label', '#ffffff', item.primary, 4.5],
    ['hover button label', '#ffffff', item.hover, 4.5],
    ['muted text', muted, background, 4.5],
    ['link', item.primary, surface, 4.5],
    ['focus on page', currentKit.shared.focus, background, 3],
    ['focus on surface', currentKit.shared.focus, surface, 3],
  ].map(([name, foreground, behind, minimum]) => {
    const ratio = contrastRatio(foreground, behind);
    return { name, foreground, background: behind, minimum, ratio: Number(ratio.toFixed(2)), pass: ratio >= minimum };
  });
  const failed = tests.filter((test) => !test.pass);
  if (failed.length) {
    throw new Error(`Contrast check failed for ${item.id}: ${failed.map((test) => test.name).join(', ')}`);
  }
  return { direction: item.id, status: 'passed against proposed palette only', pairs: tests };
});
const contrastData = { method: 'WCAG relative luminance; raw ratios used before rounding', status: 'all sampled combinations passed', reports };
for (const item of directions) {
  const mapIds = item.proposalState === 'in-current-review'
    ? directionsJson.originalDirections[item.id]?.sources || []
    : directionSourceMap.get(item.id);
  const linksForSources = [...new Map(mapIds.flatMap((id) => sourceItems.get(id) || [])
    .map(([label, url]) => [url, [label, url]])).values()];
  item.reviewEvidence = linksForSources;
  const embeddedFonts = ['Merriweather', 'Public Sans', 'Source Sans Pro'];
  if (!embeddedFonts.includes(item.headingFont) || !embeddedFonts.includes(item.bodyFont)) {
    item.fontNote ||= `Unembedded source type ${item.headingFont} / ${item.bodyFont} is shown with the bundled ${item.previewHeadingFont || 'Public Sans'} / ${item.previewBodyFont || 'Public Sans'} fallback. This is a palette and layout comparison, not a typeface proof.`;
  }
}
const swatches = (item) => [item.primary, item.hover, item.accent, item.support]
  .filter(Boolean)
  .map((color) => {
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`Invalid swatch in ${item.id}`);
    return `<span style="background:${color}" aria-hidden="true"></span>`;
  }).join('');
const cards = directions.map((item, index) => {
  const classification = item.reviewCategory === 'treatment-reference'
    ? 'Treatment reference — not a brand choice'
    : item.proposalState === 'in-current-review'
      ? 'In the original three-option review'
      : item.id === 'current-green' ? 'Current app colors, shown as a comparison'
        : 'Expanded source candidate — not yet reviewed as a whole';
  const selectedNote = item.id === currentKit.recommendedDirection
    ? '<span class="direction-status">Earlier recommendation · not a selection</span>' : '';
  return `<button class="option" type="button" data-option="${escape(item.id)}" data-category="${escape(item.reviewCategory || 'visual-direction')}" aria-pressed="false" style="--swatch:${escape(item.primary)};--direction-action:${escape(item.primary)};--direction-background:${escape(item.background || '#ffffff')}" data-treatment="${escape(item.treatment || 'comfortable')}">
      <span class="direction-index">${String(index + 1).padStart(2, '0')} · ${escape(classification)}</span>
      <span class="direction-name">${escape(item.name)}${selectedNote}</span>
      <span class="direction-summary">${escape(item.summary || item.rationale)}</span>
      <span class="direction-swatches">${swatches(item)}</span>
    </button>`;
}).join('\n');
const evidenceRows = directions.map((item, index) => {
  const evidence = item.reviewEvidence.length
    ? links(item.reviewEvidence)
    : 'See the earlier design gallery and evidence limitations below.';
  const category = item.reviewCategory === 'treatment-reference'
    ? 'Treatment reference, not an identity choice'
    : item.proposalState === 'in-current-review' ? 'Original review option' : 'Visual comparison candidate';
  return `<details class="source-row"${index === 2 ? ' open' : ''}>
    <summary><strong>${escape(item.name)}</strong><span>${escape(category)}</span></summary>
    <p>${escape(item.rationale)}</p><p class="source-row__links">${evidence}</p>
  </details>`;
}).join('\n');
const otherEvidence = directionsJson.alternateTreatment.map((item) => {
  const references = [...new Map((item.sources || []).flatMap((id) => sourceItems.get(id) || [])
    .map(([label, url]) => [url, [label, url]])).values()];
  return `<article class="panel"><h3>${escape(item.label)}</h3><p>${escape(item.detail)}</p>${references.length
    ? `<p class="source-row__links">${links(references)}</p>` : ''}</article>`;
}).join('\n');
const civicTechCards = civicTechEvidence.map((item) =>
  `<article class="civic-tech-card">
    <p class="civic-tech-date">${escape(item.date)} · ${escape(item.status)}</p>
    <h4><a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">${escape(item.title)}</a></h4>
    <p>${escape(item.finding)}</p>
    <p><strong>JAWN implication:</strong> ${escape(item.jawnImplication)}</p>
  </article>`).join('\n');
const sourceMap = `<div class="jawn-source-map">
  <p class="source-scope"><strong>What this adds:</strong> the prior shared proposal had three selectable directions. This revision preserves all 17 source specimens while separating 12 visual identity directions from five QC treatment references. The treatment references explore staff density, field/mobile use, high contrast, role cues and triage; they are not five additional platform brands.</p>
  <p class="source-scope"><strong>Scope:</strong> The historical Miro sheets remain linked, and the internal JAWN layer/surface reviews explain why identity and interface treatment are separate decisions. Recent public-sector examples below were checked against official update pages; they inform accessibility, localization and reuse patterns, not JAWN's palette. No external logos, colors or layouts were copied. The supplied Figma connection exposes no identified JAWN file; inaccessible Replit-only projects, unavailable Claude artifact bodies and uninspected archives cannot be claimed as reviewed.</p>
  <div class="source-directions">${evidenceRows}</div>
  <h3>Shared treatments, scope boundaries and preserved material</h3>
  <div class="coverage">${otherEvidence}</div>
  <h3 id="civic-tech-title">Recent civic-tech design-system work</h3>
  <p class="source-scope">Official source pages checked November 19, 2026. These are design and governance references, not a visual audit of every referenced site or proof that JAWN has adopted the work. In-progress and experimental examples are labeled as such.</p>
  <div class="civic-tech-grid">${civicTechCards}</div>
  <p><a download="JAWN-historical-design-reference.html" href="${dataHref(historyHtml, 'text/html;charset=utf-8')}">Open the complete historical gallery</a> · 25 existing Miro HTML samples cover twelve design systems plus their comparison; three older logo concepts are included there. <a href="https://miro.com/app/board/uXjVERXoLV0=/" target="_blank" rel="noopener noreferrer">Open the original Miro board</a> · <a href="https://drive.google.com/file/d/1lLf7PDNS-1jhMWvbCA4sb9u6fyM6JyMJ/view" target="_blank" rel="noopener noreferrer">Read the Maryland-specific reference (not a shared palette)</a>.</p>
</div>`;
let output = template;
const start = output.indexOf('    <section class="section" aria-labelledby="options-title">');
const end = output.indexOf('    <section class="section" aria-labelledby="tokens-title">', start);
if (start < 0 || end < 0) throw new Error('Could not find the original review direction-selector slot.');
const pickerHtml = picker
  .replace('__DIRECTION_CARDS__', cards)
  .replace('__EVIDENCE_MAP__', `${sourceMap}`);
const optionsSection = `    <section class="section" aria-labelledby="options-title">
      <div class="section-head"><div><p class="eyebrow">01 / Expanded comparison</p><h2 id="options-title">Twelve visual directions and five treatment references</h2></div><p>Choose a preview. This is not a recorded design selection or approval for rollout.</p></div>
      ${pickerHtml}
    </section>
`;
output = output.slice(0, start) + optionsSection + output.slice(end);
output = output.replace('<title>JAWN identity kit — visual review</title>',
  '<title>JAWN expanded visual direction review — unapproved revision</title>');
output = output.replace('IDENTITY KIT · VISUAL REVIEW · PROPOSED',
  'EXPANDED DIRECTION REVIEW · WORKING REVISION · NOT A RELEASE');
output = output.replace('Proposed identity · awaiting owner approval',
  'Expanded review draft · no direction selected');
output = output.replace('This is a static design proposal. It does not change application screens, permissions, agency configuration, or legal workflows.',
  'This is an unversioned review revision, not a brand release. It does not change application screens, permissions, agency configuration, or legal workflows. The existing JAWN Design folder in Google Drive is the proposed final package home, but choosing it does not approve a design.');
output = output.replace('<h2 id="tokens-title">Color with a job to do</h2>',
  '<h2 id="tokens-title">Color with a job to do</h2>');
output = output.replace('const directions=kit.directions;',
  'const directions=kit.directions;');
output = output.replace(
  'document.getElementById("heading-family").textContent=head;document.getElementById("body-family").textContent=body;text.textContent=item.rationale;caption.textContent=`Heading: ${item.headingFont}; body: ${item.bodyFont}.`;',
  'document.getElementById("heading-family").textContent=head;document.getElementById("body-family").textContent=body;text.textContent=item.rationale;caption.textContent=`Heading: ${item.previewHeadingFont||item.headingFont}; body: ${item.previewBodyFont||item.bodyFont}.${item.fontNote?` ${item.fontNote}`:""}`;'
);
output = output.replace('</head>', `<style>
    ${picker.match(/<style>([\s\S]*?)<\/style>/)[1]}
    .jawn-picker .option[aria-pressed="true"] { background:var(--direction-background,#e8f0eb); }
    .jawn-picker .direction-name { display:flex; align-items:baseline; flex-wrap:wrap; gap:.35rem; }
    .jawn-picker .direction-status { display:inline-block; color:#454545; background:#fff3cd; border:1px solid #8a5a00; border-radius:2px; padding:.08rem .3rem; font-size:.65rem; font-weight:650; letter-spacing:0; }
    .jawn-picker [role="group"] { grid-template-columns:repeat(4,minmax(0,1fr)); }
    .jawn-picker .option { min-height:12rem; }
    .jawn-picker__evidence { margin-top:1.4rem; }
    .jawn-picker__evidence .source-scope { max-width:88ch; }
    .civic-tech-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.75rem; margin:1rem 0; }
    .civic-tech-card { min-width:0; padding:1rem; border:1px solid var(--line); background:var(--surface); }
    .civic-tech-card h4 { margin:.25rem 0 .5rem; font-size:1rem; line-height:1.35; }
    .civic-tech-card p { margin:.45rem 0; max-width:72ch; }
    .civic-tech-card .civic-tech-date { color:var(--muted); font-size:.78rem; font-weight:650; }
    .civic-tech-card a { color:var(--link); text-underline-offset:.16em; }
    .source-directions { border-top:1px solid var(--line); }
    .source-row { border-bottom:1px solid var(--line); padding:.5rem 0; }
    .source-row summary { display:flex; align-items:center; justify-content:space-between; gap:.75rem; min-height:2.75rem; cursor:pointer; }
    .source-row summary span { color:var(--muted); font-size:.8rem; text-align:right; }
    .source-row p { margin:.5rem 0; max-width:84ch; }
    .source-row__links { font-size:.84rem; }
    .jawn-source-map .coverage { margin:1rem 0; }
    .jawn-source-map .panel { min-width:0; }
    .jawn-source-map a { overflow-wrap:anywhere; }
    @media(max-width:760px) { .jawn-picker [role="group"] { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    @media(max-width:420px) { .jawn-picker [role="group"] { grid-template-columns:minmax(0,1fr); } }
    @media(max-width:700px) { .civic-tech-grid { grid-template-columns:minmax(0,1fr); } }
    @media(prefers-reduced-motion:reduce) { .jawn-picker * { transition:none!important; animation:none!important; } }
  </style></head>`);
output = output.replace(
  /<script type="application\/json" id="identity-data">[\s\S]*?<\/script>/,
  `<script type="application/json" id="identity-data">${safeJson(kit)}</script>`
);
output = output.replace(
  /<script type="application\/json" id="contrast-data">[\s\S]*?<\/script>/,
  `<script type="application/json" id="contrast-data">${safeJson(contrastData)}</script>`
);
if (output.includes('__DIRECTION_CARDS__') || output.includes('__EVIDENCE_MAP__')
  || output.includes('__KIT_JSON__') || output.includes('__USWDS_CSS__') || output.includes('__FONT_CSS__')) {
  throw new Error('Expanded comparison still contains an unresolved template placeholder.');
}
const target = resolve(root, 'generated-artifacts/jawn-brand-comparison/review.html');
mkdirSync(resolve(root, 'generated-artifacts/jawn-brand-comparison'), { recursive: true });
writeFileSync(target, output);
console.log(JSON.stringify({
  artifact: 'generated-artifacts/jawn-brand-comparison/review.html',
  options: directions.map(({ id, name, proposalState }) => ({ id, name, proposalState })),
  status: 'Unversioned review revision only. Existing proposed release, manifest, archive, Drive copies, and live application are unchanged.',
}));
