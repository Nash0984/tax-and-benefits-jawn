import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { jsPDF } from 'jspdf';
import { commercialReport as report } from './commercial-report.mjs';

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const ascii = (value) => String(value).replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/[–—]/g, ' - ').replace(/ú/g, 'u').replace(/é/g, 'e');

export function renderHtml(revision) {
  const e = escapeHtml;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<title>${e(report.title)}</title><style>
:root{color-scheme:light;--ink:#183b35;--muted:#465e58;--paper:#fffefa;--line:#cad8d2}
*{box-sizing:border-box}body{margin:0;background:#edf2ef;color:var(--ink);font:17px/1.65 system-ui,sans-serif}
main{max-width:1120px;margin:auto;padding:52px 32px;background:var(--paper)}
header{border-top:8px solid var(--ink);padding-top:24px}h1{font:700 clamp(2rem,5vw,3.6rem)/1.12 Georgia,serif;margin:18px 0}
h2{font:700 1.8rem/1.2 Georgia,serif;margin:0 0 22px}h3{font-size:1.15rem}
.kicker{font-size:.8rem;letter-spacing:.12em;text-transform:uppercase;font-weight:700}
.lead{font-size:1.2rem}.verdict{padding:24px;border-left:5px solid #9b6918;background:#f7eedb;font-weight:700}
.meta,.evidence{font-size:.86rem;color:var(--muted)}section{padding:36px 0;border-bottom:1px solid var(--line)}
nav ul{columns:2;list-style:none;padding:0}nav li{margin:6px 0}a{color:#155e55;text-underline-offset:3px}
a:focus-visible{outline:3px solid #9b6918;outline-offset:4px}.table-wrap{overflow:auto}
table{border-collapse:collapse;width:100%;font-size:.92rem}caption{text-align:left;font-weight:700;margin:16px 0}
th,td{text-align:left;vertical-align:top;padding:14px 12px;border:1px solid var(--line)}th{background:#edf2ef}
td:first-child{font-weight:700;width:24%}td:nth-child(2){width:27%}code{overflow-wrap:anywhere;font-size:.88em}
.evidence li,.sources li{overflow-wrap:anywhere;margin-bottom:12px}.sources{padding-left:25px}
@media(max-width:600px){main{padding:26px 18px}nav ul{columns:1}table{min-width:650px}.verdict{padding:16px}}
@media print{body{background:white}main{padding:0;max-width:none}nav{display:none}section{break-before:page}.table-wrap{overflow:visible}table{min-width:0}tr{break-inside:avoid}a{color:inherit}}
</style></head><body><main><header><p class="kicker">Product reality · Competitive parity · Commercial readiness</p>
<h1>${e(report.title)}</h1><p class="lead">${e(report.subtitle)}</p>
<p class="meta">Assessed ${e(report.date)} · Base revision <code>${e(revision)}</code>; this review also inspected the current working tree.</p>
<p class="verdict">${e(report.verdict)}</p><p>${e(report.summary)}</p>
<h2>Positioning grounded in the implementation</h2><p>${e(report.positioning)}</p>
<h3>Three priorities</h3><ol>${report.recommendations.map((item) => `<li>${e(item)}</li>`).join('')}</ol>
<p class="meta">${e(report.methodology)}</p>
<p class="meta">This current assessment supersedes stale implementation/ML/parity claims in the November 11 report; that research remains historical, not deleted.</p></header>
<nav aria-label="Report contents"><h2>Contents</h2><ul>${report.sections.map((section) =>
    `<li><a href="#${e(section.id)}">${e(section.title)}</a></li>`).join('')}<li><a href="#sources">Sources and evidence</a></li></ul></nav>
${report.sections.map((section) => `<section id="${e(section.id)}"><h2>${e(section.title)}</h2>
${section.introduction ? `<p>${e(section.introduction)}</p>` : ''}
${(section.paragraphs || []).map((text) => `<p>${e(text)}</p>`).join('')}
${section.rows ? `<div class="table-wrap" role="region" aria-label="${e(section.title)} comparison" tabindex="0"><table>
<caption>Evidence and implications</caption><thead><tr><th scope="col">Job or topic</th><th scope="col">Assessment</th><th scope="col">Meaning for real use</th></tr></thead>
<tbody>${section.rows.map((row) => `<tr>${row.map((cell, index) => index === 0 ? `<th scope="row">${e(cell)}</th>` : `<td>${e(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
${section.evidence ? `<div class="evidence"><h3>Implementation evidence in this repository</h3><ul>${section.evidence.map((path) => `<li><code>${e(path)}</code></li>`).join('')}</ul></div>` : ''}
</section>`).join('')}
<section id="sources"><h2>Sources and evidence</h2><p>External page retrieval dates are listed with each source. Published product capabilities are vendor/organization statements, not independently benchmarked facts. Local evidence paths identify inspectable source and tests, not public links.</p>
<ol class="sources">${report.sources.map(([id, title, url, note]) => `<li value="${e(id)}"><strong>${e(title)}</strong><br>
${url.startsWith('https://') ? `<a href="${e(url)}">${e(url)}</a>` : `<code>${e(url)}</code>`}<br>${e(note)}</li>`).join('')}</ol>
<p class="meta">No real household/medical data was used. No publication or live submission was performed. PDF is a reading companion, not a tagged accessibility-conformance artifact; this HTML provides semantic headings and tables.</p></section></main></body></html>`;
}

export function renderPdf(revision) {
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  const width = 524;
  let y = 48;
  function text(value, { size = 10, bold = false, color = '#183b35', gap = 9 } = {}) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines = doc.splitTextToSize(ascii(value), width);
    for (const line of lines) {
      if (y > 727) { doc.addPage(); y = 48; }
      doc.text(line, 44, y); y += size * 1.4;
    }
    y += gap;
  }
  text('PRODUCT REALITY / COMPETITIVE PARITY / COMMERCIAL READINESS', { size: 8, bold: true });
  text(report.title, { size: 26, bold: true, gap: 16 });
  text(report.subtitle, { size: 12 });
  text(`Assessed ${report.date} | Base revision ${revision}; current working tree inspected`, { size: 8 });
  text(report.verdict, { size: 14, bold: true, color: '#855b17' });
  text(report.summary, { size: 11 });
  text('Positioning grounded in the implementation', { size: 14, bold: true });
  text(report.positioning);
  report.recommendations.forEach((item, index) => text(`${index + 1}. ${item}`));
  text(report.methodology, { size: 9 });
  text('Supersedes stale implementation claims in the November 11 report. Earlier research remains historical.', { size: 9, bold: true });
  for (const section of report.sections) {
    doc.addPage(); y = 48;
    text(section.title, { size: 21, bold: true, gap: 16 });
    if (section.introduction) text(section.introduction);
    for (const paragraph of section.paragraphs || []) text(paragraph);
    for (const [topic, assessment, implication] of section.rows || []) {
      if (y > 650) { doc.addPage(); y = 48; }
      text(`${topic} | ${assessment}`, { size: 10, bold: true, gap: 3 });
      text(implication, { size: 9.5, gap: 13 });
    }
    if (section.evidence) text(`Repository evidence: ${section.evidence.join('; ')}`, { size: 8, color: '#465e58' });
  }
  doc.addPage(); y = 48;
  text('Sources and evidence', { size: 21, bold: true });
  for (const [id, title, url, note] of report.sources) {
    text(`[${id}] ${title}`, { bold: true, gap: 2 });
    text(url, { size: 8, gap: 3 });
    text(note, { size: 9 });
  }
  text('No real household/medical data was used. No publication or live submission was performed. The PDF is not tagged; use the semantic HTML report for accessible reading.', { size: 9 });
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setFontSize(8); doc.setTextColor('#465e58');
    doc.text(`Commercial viability | ${report.date}`, 44, 766);
    doc.text(`${page} / ${pages}`, 568, 766, { align: 'right' });
  }
  doc.setProperties({ title: report.title, subject: report.subtitle, author: 'Tax & Benefits JAWN' });
  return { bytes: Buffer.from(doc.output('arraybuffer')), pages };
}

export async function generateReport() {
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const html = renderHtml(revision);
  if (Buffer.byteLength(html) > 5_242_880) throw new Error('Report exceeds the HTML size budget.');
  const pdf = renderPdf(revision);
  const output = resolve('generated-artifacts');
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, 'public-benefits-competitive-analysis.html'), html);
  await writeFile(resolve(output, 'public-benefits-competitive-analysis.pdf'), pdf.bytes);
  console.log(JSON.stringify({ pages: pdf.pages, htmlBytes: Buffer.byteLength(html), pdfBytes: pdf.bytes.length, applicationBaseline: revision }));
}
