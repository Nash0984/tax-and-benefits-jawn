import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { jsPDF } from 'jspdf';
import { report } from './competitive-analysis-data.mjs';

const outputDir = resolve('generated-artifacts');
// Preserve the earlier research without overwriting the current assessment.
const pdfPath = resolve(outputDir, 'historical-competitive-analysis-2026-11-11.pdf');
const htmlPath = resolve(outputDir, 'historical-competitive-analysis-2026-11-11.html');
const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
const pageWidth = 612;
const pageHeight = 792;
const margin = 36;
const contentWidth = pageWidth - margin * 2;
const ink = [24, 40, 57];
const muted = [87, 105, 119];
const teal = [0, 117, 124];
const pale = [238, 247, 247];
const line = [216, 226, 231];
let page = 0;

function startPage(kicker, title, subtitle = '') {
  if (page > 0) doc.addPage();
  page += 1;
  doc.setFillColor(...ink);
  doc.rect(0, 0, pageWidth, 11, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...teal);
  doc.text(kicker.toUpperCase(), margin, 38);
  doc.setFontSize(23);
  doc.setTextColor(...ink);
  doc.text(title, margin, 68);
  let y = 88;
  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...muted);
    y = paragraph(subtitle, margin, y, contentWidth, { size: 9.5, color: muted, leading: 12 }) + 10;
  }
  return y;
}

function paragraph(text, x, y, width, options = {}) {
  const { size = 9.5, color = ink, leading = size * 1.38, bold = false } = options;
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(size);
  doc.setTextColor(...color);
  const lines = doc.splitTextToSize(String(text), width);
  doc.text(lines, x, y);
  return y + lines.length * leading;
}

function label(text, x, y, color = teal) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...color);
  doc.text(text.toUpperCase(), x, y);
}

function bullet(text, x, y, width, options = {}) {
  doc.setFillColor(...(options.dotColor || teal));
  doc.circle(x + 3, y - 3, 2.2, 'F');
  return paragraph(text, x + 13, y, width - 13, options) + 4;
}

function card(x, y, width, height, options = {}) {
  doc.setFillColor(...(options.fill || [255, 255, 255]));
  doc.setDrawColor(...(options.border || line));
  doc.setLineWidth(0.8);
  doc.roundedRect(x, y, width, height, 7, 7, 'FD');
}

function footer() {
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...line);
    doc.line(margin, 756, pageWidth - margin, 756);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    doc.text('Public benefits verification | Public-source snapshot | ' + report.date, margin, 771);
    doc.text(`${i} / ${total}`, pageWidth - margin, 771, { align: 'right' });
  }
}

function pageOne() {
  startPage('Competitive analysis and design direction', report.title);
  doc.setFillColor(...ink);
  doc.roundedRect(margin, 105, contentWidth, 112, 9, 9, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(223, 237, 239);
  doc.text('PRODUCT DIRECTION  |  ' + report.date.toUpperCase(), margin + 20, 130);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text('Build a verification layer,', margin + 20, 162);
  doc.text('not another eligibility system.', margin + 20, 186);
  let y = 242;
  label('Executive summary', margin, y);
  y = paragraph(report.summary, margin, y + 17, contentWidth, { size: 11, leading: 16 }) + 17;
  label('Three decisions to guide the roadmap', margin, y);
  y += 20;
  for (let i = 0; i < report.recommendations.length; i += 1) {
    y = bullet(`${i + 1}. ${report.recommendations[i]}`, margin + 2, y, contentWidth - 2, { size: 9.5, leading: 13 }) + 7;
  }
  const boxY = Math.max(y + 4, 520);
  card(margin, boxY, contentWidth, 168, { fill: pale, border: pale });
  label('What the repository actually contains', margin + 16, boxY + 22);
  let cy = boxY + 42;
  for (const item of report.appSnapshot) {
    cy = bullet(item, margin + 15, cy, contentWidth - 30, { size: 8.4, leading: 11, dotColor: ink }) + 4;
  }
  paragraph('Prepared for product planning. Synthetic development only; not a procurement, compliance, or production-readiness assessment.', margin, 728, contentWidth, { size: 8, color: muted, leading: 10 });
}

function pageTwo() {
  let y = startPage('Competitive alternatives', 'Where buyers already invest', 'A focused scan of adjacent public-benefits platforms. Vendor capabilities below are taken from public descriptions, not hands-on product tests.');
  for (const [index, vendor] of report.alternatives.entries()) {
    const x = margin;
    const width = contentWidth;
    const height = 104;
    card(x, y, width, height);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...ink);
    doc.text(vendor.name, x + 14, y + 19);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...teal);
    doc.text(vendor.category, x + width - 14, y + 19, { align: 'right' });
    let cy = paragraph(vendor.offer, x + 14, y + 37, width - 28, { size: 8.2, leading: 10.4 }) + 2;
    cy = paragraph(`${vendor.fit} ${vendor.evidence}`, x + 14, cy, width - 28, { size: 7.6, color: muted, leading: 9.5 }) + 2;
    paragraph(`Scale: ${vendor.scale}  |  Pricing: ${vendor.pricing}  |  Sources: ${vendor.refs.map((ref) => `[${ref}]`).join(', ')}`, x + 14, cy, width - 28, { size: 7.2, color: muted, leading: 9 });
    y += height + 7;
  }
  y += 1;
  card(margin, y, contentWidth, 61, { fill: pale, border: pale });
  label(report.statusQuo.name, margin + 14, y + 18);
  paragraph(report.statusQuo.offer, margin + 14, y + 35, contentWidth - 28, { size: 8.2, leading: 10 });
  paragraph(`Sources: ${report.statusQuo.refs.map((ref) => `[${ref}]`).join(', ')}`, margin + 14, y + 55, contentWidth - 28, { size: 7, color: muted, leading: 8 });
}

function pageThree() {
  let y = startPage('Capability comparison', 'The current gap is integration maturity', 'This is a source-based comparison of published scope, not a quality ranking. A capability not found in reviewed public material is marked as unverified, not absent.');
  const x = margin;
  const labelWidth = 153;
  const colWidth = (contentWidth - labelWidth) / report.matrix.columns.length;
  const headerHeight = 44;
  doc.setFillColor(...ink);
  doc.rect(x, y, contentWidth, headerHeight, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(255, 255, 255);
  doc.text('CAPABILITY', x + 8, y + 17);
  report.matrix.columns.forEach((column, index) => {
    const lines = doc.splitTextToSize(column, colWidth - 8);
    doc.text(lines, x + labelWidth + index * colWidth + colWidth / 2, y + 16, { align: 'center' });
  });
  y += headerHeight;
  const rowHeight = 57;
  report.matrix.rows.forEach((row, rowIndex) => {
    doc.setFillColor(...(rowIndex % 2 ? [248, 250, 251] : [255, 255, 255]));
    doc.rect(x, y, contentWidth, rowHeight, 'F');
    doc.setDrawColor(...line);
    doc.line(x, y + rowHeight, x + contentWidth, y + rowHeight);
    paragraph(row.label, x + 8, y + 19, labelWidth - 16, { size: 8, bold: true, leading: 10 });
    row.values.forEach((value, index) => {
      const color = value.startsWith('No') ? [170, 63, 53] : value.includes('Yes') ? teal : muted;
      const lines = doc.splitTextToSize(value, colWidth - 8);
      doc.setFont('helvetica', value.startsWith('No') ? 'bold' : 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(...color);
      doc.text(lines, x + labelWidth + index * colWidth + colWidth / 2, y + 18, { align: 'center' });
    });
    y += rowHeight;
  });
  y += 17;
  card(margin, y, contentWidth, 86, { fill: pale, border: pale });
  label('How to read this', margin + 14, y + 21);
  paragraph(report.matrix.note, margin + 14, y + 40, contentWidth - 28, { size: 8.2, leading: 11 });
  paragraph('Bottom line: the prototype has useful boundaries and a narrow workflow, but cannot yet compete on live integrations, full program coverage, or independently measured outcomes.', margin, y + 110, contentWidth, { size: 10, bold: true, leading: 14 });
}

function pageFour() {
  let y = startPage('Position and opportunity', 'A credible wedge is still a hypothesis', 'The map compares advertised product scope and deployment claims. It does not measure service quality, price, or implementation success.');
  const plotX = 90;
  const plotY = 150;
  const plotW = 318;
  const plotH = 292;
  doc.setFillColor(250, 252, 252);
  doc.rect(plotX, plotY, plotW, plotH, 'F');
  doc.setDrawColor(...line);
  doc.setLineWidth(1);
  doc.rect(plotX, plotY, plotW, plotH);
  doc.setDrawColor(232, 238, 241);
  doc.line(plotX + plotW / 2, plotY, plotX + plotW / 2, plotY + plotH);
  doc.line(plotX, plotY + plotH / 2, plotX + plotW, plotY + plotH / 2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text('Narrow workflow', plotX, plotY + plotH + 17);
  doc.text('Full eligibility lifecycle', plotX + plotW, plotY + plotH + 17, { align: 'right' });
  doc.text('Deployment scale', plotX - 4, plotY - 9);
  doc.text('Publicly described', plotX - 4, plotY + 9);
  doc.text('Synthetic / unconnected', plotX - 4, plotY + plotH - 4);

  const plotColors = {
    current: [187, 67, 52],
    vendor: teal,
  };
  const legendX = 430;
  let legendY = plotY + 10;
  report.positioning.points.forEach((point, index) => {
    const cx = plotX + point.x / 100 * plotW;
    const cy = plotY + plotH - point.y / 100 * plotH;
    doc.setFillColor(...(plotColors[point.kind || 'vendor']));
    doc.circle(cx, cy, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(255, 255, 255);
    doc.text(String(index + 1), cx, cy + 2.5, { align: 'center' });
    doc.setFillColor(...(plotColors[point.kind || 'vendor']));
    doc.circle(legendX + 4, legendY - 2, 4, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...ink);
    doc.text(`${index + 1}. ${point.label}`, legendX + 14, legendY);
    legendY += 27;
  });
  let noteY = plotY + plotH + 39;
  noteY = paragraph(report.positioning.note, margin, noteY, contentWidth, { size: 8, color: muted, leading: 10 }) + 14;
  label('Kano: table stakes to candidate delighter', margin, noteY);
  noteY += 17;
  const gap = 10;
  const boxW = (contentWidth - gap * 2) / 3;
  report.kano.forEach((item, index) => {
    const bx = margin + index * (boxW + gap);
    card(bx, noteY, boxW, 130, { fill: index === 1 ? pale : [255, 255, 255], border: index === 1 ? pale : line });
    paragraph(item.title, bx + 12, noteY + 22, boxW - 24, { size: 9, bold: true, leading: 11 });
    paragraph(item.text, bx + 12, noteY + 45, boxW - 24, { size: 7.7, color: muted, leading: 10 });
  });
}

function pageCompetitionOptions() {
  let y = startPage(
    'Competitive strategy',
    'Four ways to compete, with one credible first move',
    'These are strategic options, not claims about competitor weaknesses. The first route fits this prototype best; the others require different partners, funding, and proof.',
  );
  label('Strategic options', margin, y);
  y += 18;
  const gapX = 10;
  const gapY = 10;
  const boxW = (contentWidth - gapX) / 2;
  const boxH = 154;
  report.competitionOptions.forEach((option, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const bx = margin + col * (boxW + gapX);
    const by = y + row * (boxH + gapY);
    card(bx, by, boxW, boxH, {
      fill: index === 0 ? pale : [255, 255, 255],
      border: index === 0 ? pale : line,
    });
    paragraph(option.title, bx + 11, by + 18, boxW - 22, { size: 8.8, bold: true, leading: 10 });
    label(option.label, bx + 11, by + 31, index === 0 ? teal : muted);
    paragraph(`Targets: ${option.targets} [${option.refs.join(', ')}]`, bx + 11, by + 45, boxW - 22, { size: 6.9, color: muted, leading: 8.2 });
    paragraph(`Move: ${option.move}`, bx + 11, by + 66, boxW - 22, { size: 7.1, leading: 8.4 });
    paragraph(`Upside: ${option.advantage}`, bx + 11, by + 89, boxW - 22, { size: 7, color: muted, leading: 8.2 });
    paragraph(`Risk: ${option.tradeoff}`, bx + 11, by + 108, boxW - 22, { size: 7, color: muted, leading: 8.2 });
    paragraph(`Proof gate: ${option.proof}`, bx + 11, by + 129, boxW - 22, { size: 7, bold: true, leading: 8.2 });
  });
  y += 2 * (boxH + gapY) + 2;
  label('Response by competitor', margin, y);
  y += 17;
  for (const item of report.competitorResponses) {
    card(margin, y, contentWidth, 43, { fill: [255, 255, 255], border: line });
    label(item.target, margin + 10, y + 17);
    paragraph(`${item.response} [${item.refs.join(', ')}]`, margin + 147, y + 17, contentWidth - 160, { size: 7.1, color: muted, leading: 8.4 });
    y += 49;
  }
  y += 2;
  card(margin, y, contentWidth, 48, { fill: ink, border: ink });
  paragraph('Recommended sequence: prove the agency-controlled overlay first; pursue an embedded partner route if procurement blocks direct adoption. Reconsider a full-suite challenge only after repeatable outcomes and delivery capacity exist.', margin + 12, y + 20, contentWidth - 24, { size: 7.7, color: [255, 255, 255], leading: 9.2 });
}

function pageNovelIdeas() {
  let y = startPage(
    'Competitive opportunities',
    'Potentially novel ideas worth testing',
    '“Novel” is not established by this public-source scan. The opportunity is in a distinctive combination and measurable execution—not a claim that competitors lack these features.',
  );
  label('Candidate product bets', margin, y);
  y += 18;
  for (const [index, idea] of report.novelIdeas.entries()) {
    const height = 153;
    card(margin, y, contentWidth, height, { fill: index === 1 ? pale : [255, 255, 255], border: index === 1 ? pale : line });
    paragraph(`${index + 1}. ${idea.name}`, margin + 13, y + 20, contentWidth - 26, { size: 9.6, bold: true, leading: 11 });
    paragraph(`Concept: ${idea.idea}`, margin + 13, y + 43, contentWidth - 26, { size: 7.5, leading: 9 });
    paragraph(`Competitive angle: ${idea.competitiveAngle}`, margin + 13, y + 70, contentWidth - 26, { size: 7.5, leading: 9 });
    paragraph(`What the scan shows: ${idea.pressure} [${idea.refs.join(', ')}]`, margin + 13, y + 97, contentWidth - 26, { size: 7.2, color: muted, leading: 8.6 });
    paragraph(`Evidence to earn the claim: ${idea.test}`, margin + 13, y + 126, contentWidth - 26, { size: 7.2, bold: true, leading: 8.6 });
    y += height + 9;
  }
  y += 1;
  card(margin, y, contentWidth, 54, { fill: ink, border: ink });
  paragraph(report.noveltyCaveat, margin + 12, y + 20, contentWidth - 24, { size: 7.5, color: [255, 255, 255], leading: 9 });
}

function pageMachineLearning() {
  let y = startPage(
    'Machine learning and predictive analytics',
    'What exists now—and what could follow',
    'In the imported app, no trained model was found. Separate live codebases contain prediction and analytics work; the appendix separates source code from validation and deployment evidence.',
  );
  label('Current implementation', margin, y);
  y += 17;
  card(margin, y, contentWidth, 119, { fill: pale, border: pale });
  let currentY = y + 17;
  for (const item of report.machineLearning.current) {
    currentY = bullet(item, margin + 10, currentY, contentWidth - 20, { size: 7.5, leading: 9.2 }) + 3;
  }
  y += 128;
  y = paragraph(report.machineLearning.adjacentResearch, margin, y, contentWidth, { size: 7.2, color: muted, leading: 9 }) + 10;
  label('Build opportunities, ordered by safer proof', margin, y);
  y += 17;
  for (const [index, opportunity] of report.machineLearning.opportunities.entries()) {
    const height = 91;
    card(margin, y, contentWidth, height, { fill: index === 1 ? pale : [255, 255, 255], border: index === 1 ? pale : line });
    paragraph(`${opportunity.title}  |  ${opportunity.type}`, margin + 12, y + 18, contentWidth - 24, { size: 8.5, bold: true, leading: 10 });
    paragraph(`Build: ${opportunity.idea}`, margin + 12, y + 39, contentWidth - 24, { size: 7.1, leading: 8.4 });
    paragraph(`Why it could help: ${opportunity.advantage}`, margin + 12, y + 58, contentWidth - 24, { size: 7, color: muted, leading: 8.2 });
    paragraph(`Gate: ${opportunity.gate}`, margin + 12, y + 76, contentWidth - 24, { size: 7, bold: true, leading: 8.2 });
    y += height + 7;
  }
  y += 2;
  label('Guardrails for any model', margin, y);
  y += 15;
  card(margin, y, contentWidth, 100, { fill: ink, border: ink });
  let guardY = y + 15;
  for (const item of report.machineLearning.guardrails) {
    guardY = bullet(item, margin + 12, guardY, contentWidth - 24, { size: 7.2, color: [255, 255, 255], leading: 8.6, dotColor: [143, 219, 218] }) + 2;
  }
}

function pageFive() {
  let y = startPage('Design thinking | Discover and define', report.framework, 'A Double Diamond is appropriate because the buyer, scope, and usable product category are not yet proven. These are evidence-based hypotheses, not validated personas.');
  card(margin, y, contentWidth, 96, { fill: ink, border: ink });
  label('How might we', margin + 16, y + 22, [143, 219, 218]);
  paragraph(report.hmw, margin + 16, y + 43, contentWidth - 32, { size: 10.5, color: [255, 255, 255], leading: 14 });
  y += 120;
  label('Three research insights', margin, y);
  y += 18;
  for (const [index, insight] of report.insights.entries()) {
    card(margin, y, contentWidth, 140, { fill: index === 1 ? pale : [255, 255, 255], border: index === 1 ? pale : line });
    label(`INSIGHT ${index + 1}`, margin + 14, y + 19);
    paragraph(insight.title, margin + 92, y + 19, contentWidth - 107, { size: 10, bold: true, leading: 12 });
    label('Evidence', margin + 14, y + 45, muted);
    paragraph(`${insight.evidence} Sources: ${insight.refs.map((ref) => `[${ref}]`).join(', ')}`, margin + 92, y + 45, contentWidth - 107, { size: 8, color: muted, leading: 10 });
    label('Implication', margin + 14, y + 103, muted);
    paragraph(insight.implication, margin + 92, y + 103, contentWidth - 107, { size: 8.4, leading: 10.5 });
    y += 151;
  }
  paragraph('Research boundary: no applicant, caseworker, partner, or procurement interviews were available. Test with people in those roles before treating this as a product requirement.', margin, y + 3, contentWidth, { size: 8.2, color: muted, leading: 10 });
}

function pageSix() {
  let y = startPage('Design thinking | Develop', 'Three concepts, one shared handoff', 'Each concept starts from a user need, but the combined workflow should keep decision authority with the agency and expose its evidence.');
  for (const [index, concept] of report.concepts.entries()) {
    const height = 145;
    card(margin, y, contentWidth, height, { fill: index === 1 ? pale : [255, 255, 255], border: index === 1 ? pale : line });
    label(`CONCEPT ${index + 1}  |  ${concept.user}`, margin + 14, y + 20);
    paragraph(concept.name, margin + 14, y + 42, contentWidth - 28, { size: 12, bold: true, leading: 14 });
    paragraph(concept.idea, margin + 14, y + 63, contentWidth - 28, { size: 8.4, leading: 11 });
    paragraph(`Desirable: ${concept.desirable}  |  Feasible: ${concept.feasible}  |  Viable: ${concept.viable}`, margin + 14, y + 106, contentWidth - 28, { size: 7.4, color: muted, leading: 9.2 });
    paragraph(`Riskiest assumption: ${concept.risk}`, margin + 14, y + 128, contentWidth - 28, { size: 7.7, bold: true, leading: 9.2 });
    y += height + 10;
  }
  y += 1;
  label('Adoption forces for the recommended handoff', margin, y);
  y += 18;
  for (const [force, text] of report.adoptionForces) {
    label(force, margin + 4, y, force === 'Anxiety' ? [164, 91, 55] : teal);
    y = paragraph(text, margin + 84, y, contentWidth - 88, { size: 8, color: muted, leading: 10 }) + 7;
  }
  paragraph('Balance: the operational pain and promise of shared evidence are meaningful, but integration anxiety and incumbent-system habits are strong. Adoption is not yet proven.', margin, y + 2, contentWidth, { size: 8.5, bold: true, leading: 11 });
}

function pageSeven() {
  let y = startPage('Design thinking | Deliver', 'Validate before expanding scope', 'Start with the narrowest workflow that tests the integration-first value proposition. Keep all testing synthetic until agency approvals and production controls are documented.');
  for (const [index, phase] of report.plan.entries()) {
    const height = 133;
    card(margin, y, contentWidth, height, { fill: index === 0 ? pale : [255, 255, 255], border: index === 0 ? pale : line });
    label(`${phase.phase}  |  ${phase.timing}`, margin + 14, y + 21);
    paragraph(phase.work, margin + 14, y + 45, contentWidth - 28, { size: 9, leading: 12 });
    label('Exit gate', margin + 14, y + 91, muted);
    paragraph(phase.gate, margin + 78, y + 91, contentWidth - 92, { size: 8.1, color: muted, leading: 10 });
    y += height + 10;
  }
  y += 1;
  label('Assumptions to test first', margin, y);
  y += 17;
  for (const assumption of report.assumptions) y = bullet(assumption, margin + 2, y, contentWidth - 4, { size: 8.1, leading: 10.2 }) + 3;
  y += 4;
}

function pageEight() {
  let y = startPage('Design thinking | Test', 'Questions before a pilot', 'Ask applicants/helpers, caseworkers, agency leaders, and IT/integration staff separately. Keep the prototype synthetic and the questions focused on actual tasks.');
  label('Buyer and user interview questions', margin, y);
  y += 20;
  for (const [index, question] of report.pilotQuestions.entries()) {
    card(margin, y, contentWidth, 73, { fill: index % 2 ? [255, 255, 255] : pale, border: index % 2 ? line : pale });
    label(`QUESTION ${index + 1}`, margin + 14, y + 21);
    paragraph(question, margin + 92, y + 21, contentWidth - 108, { size: 9, leading: 12 });
    y += 84;
  }
  y += 3;
  label('Assumptions to test first', margin, y);
  y += 18;
  for (const assumption of report.assumptions) y = bullet(assumption, margin + 2, y, contentWidth - 4, { size: 8.1, leading: 10.2 }) + 4;
  y += 6;
  card(margin, y, contentWidth, 90, { fill: ink, border: ink });
  label('Conviction', margin + 14, y + 23, [143, 219, 218]);
  paragraph(report.conviction, margin + 94, y + 23, contentWidth - 108, { size: 8.5, color: [255, 255, 255], leading: 11 });
}

function pageNine() {
  let y = startPage('Evidence and caveats', 'Sources and research limits', 'Public evidence reviewed on November 10, 2026. Vendor materials describe their own offers; official guidance and independent implementation advice are cited separately.');
  for (const source of report.sources) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.1);
    doc.setTextColor(...ink);
    doc.text(`[${source.id}] ${source.title}`, margin, y);
    y += 12;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...teal);
    const urlLines = doc.splitTextToSize(source.url, contentWidth - 9);
    doc.text(urlLines, margin + 9, y);
    y += urlLines.length * 9 + 7;
  }
  y += 2;
  label('Limitations', margin, y);
  y += 16;
  for (const item of report.limitations) y = bullet(item, margin + 2, y, contentWidth - 4, { size: 7.5, color: muted, leading: 9.2, dotColor: muted }) + 2;
  y += 2;
  paragraph(report.repositoryNote, margin, y, contentWidth, { size: 7.1, color: muted, leading: 9 });
}

function pagePortfolioAudit() {
  let y = startPage(
    'Code coverage supplement',
    'What the live repositories contain',
    report.portfolioAudit.summary,
  );
  for (const [index, item] of report.portfolioAudit.codebases.entries()) {
    const height = 137;
    card(margin, y, contentWidth, height, {
      fill: index === 1 ? pale : [255, 255, 255],
      border: index === 1 ? pale : line,
    });
    paragraph(`${item.name}  |  ${item.repository}`, margin + 12, y + 20, contentWidth - 24, { size: 9.4, bold: true, leading: 11 });
    paragraph(item.status, margin + 12, y + 38, contentWidth - 24, { size: 8, color: teal, leading: 10 });
    paragraph(item.location, margin + 12, y + 55, contentWidth - 24, { size: 8, color: muted, leading: 10 });
    paragraph(item.detail, margin + 12, y + 87, contentWidth - 24, { size: 8, leading: 10 });
    y += height + 6;
  }
  y = paragraph(report.portfolioAudit.positioning, margin, y + 10, contentWidth, { size: 8.5, bold: true, leading: 11 }) + 12;
  card(margin, y, contentWidth, 100, { fill: ink, border: ink });
  label('What code transfer would mean', margin + 12, y + 20, [143, 219, 218]);
  paragraph(report.portfolioAudit.transferImplication, margin + 12, y + 40, contentWidth - 24, { size: 8.4, color: [255, 255, 255], leading: 11 });
}

function pagePortfolioEvidence() {
  let y = startPage(
    'Portfolio evidence supplement',
    'Prediction code is not a performance claim',
    'These capabilities belong to the sibling projects named on the previous page, not to this imported app.',
  );
  label('Predictive code and its limits', margin, y);
  y += 16;
  for (const item of report.portfolioAudit.predictive) {
    y = bullet(item, margin + 2, y, contentWidth - 4, { size: 9, leading: 12 }) + 10;
  }
  y += 2;
  label('Connected-source checks', margin, y);
  y += 14;
  for (const item of report.portfolioAudit.connectedSources) {
    y = bullet(item, margin + 2, y, contentWidth - 4, { size: 8, color: muted, leading: 10 }) + 5;
  }
  y += 10;
  label('Live code and design references', margin, y);
  y += 14;
  for (const source of report.portfolioAudit.references) {
    y = paragraph(`${source.label}: ${source.url}`, margin, y, contentWidth, { size: 7, color: teal, leading: 9 }) + 5;
  }
}

function drawReusePlan(item, y, height = 260) {
  card(margin, y, contentWidth, height, { fill: [255, 255, 255] });
  paragraph(item.title, margin + 13, y + 20, contentWidth - 26, { size: 10, bold: true, leading: 12 });
  paragraph(`Source: ${item.source}`, margin + 13, y + 39, contentWidth - 26, { size: 7.1, color: muted, leading: 8.4 });
  paragraph(`Benefit: ${item.benefit}`, margin + 13, y + 61, contentWidth - 26, { size: 7.3, leading: 9 });
  paragraph(`Transfer: ${item.transfer}`, margin + 13, y + 88, contentWidth - 26, { size: 7.3, leading: 9 });
  paragraph(`Fit here: ${item.fit}`, margin + 13, y + 120, contentWidth - 26, { size: 7.3, leading: 9 });
  paragraph(`Validation: ${item.validation}`, margin + 13, y + 153, contentWidth - 26, { size: 7.2, leading: 8.7 });
  paragraph(`Limit: ${item.limits}`, margin + 13, y + 187, contentWidth - 26, { size: 7.1, leading: 8.5 });
  paragraph(`Priority: ${item.priority}`, margin + 13, y + 224, contentWidth - 26, { size: 7.2, bold: true, leading: 8.7 });
}

function pageReusePlans() {
  let y = startPage(
    'Specific transfer plans',
    'Aggregate forecasts and outcome monitoring',
    'These plans transfer selected logic only, not sibling applications or their database, identity, or tenant layers.',
  );
  drawReusePlan(report.portfolioAudit.reuseCandidates[0], y, 260);
  y += 271;
  drawReusePlan(report.portfolioAudit.reuseCandidates[1], y, 260);
}

function pageModelGatePlan() {
  let y = startPage(
    'Specific transfer plan',
    'Defer model gates until a model exists',
    'JAWN code offers a small governance primitive, not a predictive model or a ready-made registry.',
  );
  drawReusePlan(report.portfolioAudit.reuseCandidates[2], y, 260);
  y += 274;
  label('Recommended transfer order', margin, y);
  y += 16;
  card(margin, y, contentWidth, 83, { fill: ink, border: ink });
  paragraph(report.portfolioAudit.transferPlanSummary, margin + 12, y + 18, contentWidth - 24, { size: 8, color: [255, 255, 255], leading: 10 });
}

function pageGithubFindings() {
  let y = startPage(
    'GitHub solution finder',
    'Code and patterns worth evaluating',
    report.githubFindings.summary,
  );
  for (const item of report.githubFindings.candidates) {
    card(margin, y, contentWidth, 91, { fill: [255, 255, 255] });
    paragraph(item.name, margin + 10, y + 16, contentWidth - 20, { size: 8.5, bold: true, leading: 10 });
    paragraph(item.status, margin + 10, y + 29, contentWidth - 20, { size: 6.5, color: teal, leading: 7.5 });
    paragraph(`${item.url}${item.secondaryUrl ? `  |  ${item.secondaryUrl}` : ''}`, margin + 10, y + 39, contentWidth - 20, { size: 5.8, color: muted, leading: 6.6 });
    paragraph(item.fit, margin + 10, y + 53, contentWidth - 20, { size: 6.6, leading: 7.7 });
    paragraph(`Suggested use: ${item.recommendation}`, margin + 10, y + 72, contentWidth - 20, { size: 6.4, leading: 7.4 });
    y += 96;
  }
  y += 1;
  label('Useful, but not production code', margin, y);
  y += 13;
  for (const item of report.githubFindings.historical) {
    y = bullet(item, margin + 2, y, contentWidth - 4, { size: 6.3, color: muted, leading: 7.3 }) + 2;
  }
  y += 3;
  card(margin, y, contentWidth, 53, { fill: ink, border: ink });
  paragraph(report.githubFindings.productRecommendation, margin + 10, y + 16, contentWidth - 20, { size: 6.6, color: [255, 255, 255], leading: 7.8 });
}

function pagePhiladelphiaTaxTransfer() {
  let y = startPage(
    'Sister-project transfer opportunity',
    'Philadelphia property-tax code is in JAWN',
    report.portfolioAudit.philadelphiaTax.summary,
  );
  for (const item of report.portfolioAudit.philadelphiaTax.programs) {
    card(margin, y, contentWidth, 104, {
      fill: item.code === 'PHL_HOMESTEAD' ? pale : [255, 255, 255],
      border: item.code === 'PHL_HOMESTEAD' ? pale : line,
    });
    paragraph(`${item.name} (${item.code})`, margin + 10, y + 17, contentWidth - 20, { size: 8.4, bold: true, leading: 10 });
    paragraph(`Sibling source: ${item.source}`, margin + 10, y + 33, contentWidth - 20, { size: 6.4, color: muted, leading: 7.4 });
    paragraph(item.detail, margin + 10, y + 69, contentWidth - 20, { size: 6.8, leading: 8 });
    y += 112;
  }
  y += 2;
  label('Recommended first transfer', margin, y);
  y += 14;
  card(margin, y, contentWidth, 70, { fill: ink, border: ink });
  paragraph(report.portfolioAudit.philadelphiaTax.reusePlan, margin + 10, y + 16, contentWidth - 20, { size: 7.1, color: [255, 255, 255], leading: 8.5 });
  y += 81;
  label('Checks required before reuse', margin, y);
  y += 13;
  for (const item of report.portfolioAudit.philadelphiaTax.safeguards) {
    y = bullet(item, margin + 2, y, contentWidth - 4, { size: 6.6, color: muted, leading: 7.8 }) + 3;
  }
}

function pagePhiladelphiaProgramInventory() {
  let y = startPage(
    'Cross-level product direction',
    'One journey, separate program decisions',
    report.portfolioAudit.cityProgramInventory.scopeLimit,
  );
  for (const group of report.portfolioAudit.cityProgramInventory.groups) {
    card(margin, y, contentWidth, 118, { fill: pale, border: pale });
    paragraph(group.title, margin + 10, y + 16, contentWidth - 20, { size: 8, bold: true, leading: 9.5 });
    paragraph(group.items.join(' · '), margin + 10, y + 33, contentWidth - 20, { size: 6.5, leading: 7.7 });
    paragraph(group.status, margin + 10, y + 64, contentWidth - 20, { size: 6.3, color: muted, leading: 7.5 });
    paragraph(`${group.sourceLabel}: ${group.sourceUrl}`, margin + 10, y + 94, contentWidth - 20, { size: 5.9, color: teal, leading: 7 });
    y += 126;
  }
  label('Design and audit boundary', margin, y + 2);
  y += 16;
  card(margin, y, contentWidth, 66, { fill: ink, border: ink });
  paragraph(report.portfolioAudit.cityProgramInventory.crossLevel, margin + 10, y + 16, contentWidth - 20, { size: 7.1, color: [255, 255, 255], leading: 8.5 });
}

await mkdir(outputDir, { recursive: true });
pageOne();
pageTwo();
pageThree();
pageFour();
pageCompetitionOptions();
pageNovelIdeas();
pageMachineLearning();
pageFive();
pageSix();
pageSeven();
pageEight();
pageNine();
pagePortfolioAudit();
pagePortfolioEvidence();
pageReusePlans();
pageModelGatePlan();
pageGithubFindings();
pagePhiladelphiaTaxTransfer();
pagePhiladelphiaProgramInventory();
footer();
doc.setProperties({
  title: report.title,
  subject: 'Competitive analysis and design direction for a synthetic public-benefits verification prototype',
  author: 'Tax & Benefits JAWN',
  keywords: 'SNAP, Medicaid, eligibility, verification, public benefits, product design',
});
const pdfBytes = Buffer.from(doc.output('arraybuffer'));
await writeFile(pdfPath, pdfBytes);

const preview = await build({
  entryPoints: [resolve('scripts/competitive-analysis-preview.jsx')],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  target: ['es2020'],
  jsx: 'automatic',
  minify: true,
});
const script = preview.outputFiles.find((file) => file.contents.length > 0).text;
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${report.title} - Competitive analysis</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#e9eff2;color:#182839;font:15px/1.48 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}.toolbar{position:sticky;top:0;z-index:2;background:#182839;color:#fff;padding:12px max(20px,calc((100vw - 816px)/2));display:flex;justify-content:space-between;gap:12px;align-items:center}.toolbar a{color:#fff;border:1px solid #86c9c8;border-radius:6px;padding:8px 12px;text-decoration:none}.report{padding:24px 12px 50px}.page{width:min(816px,100%);min-height:1056px;margin:0 auto 24px;padding:64px 56px 62px;background:white;box-shadow:0 12px 36px #1b32411c;position:relative;overflow:hidden}.page:before{content:"";position:absolute;inset:0 0 auto;height:14px;background:#182839}.eyebrow{font-size:12px;letter-spacing:.13em;color:#00757c;font-weight:800;text-transform:uppercase}.page h1{font-size:35px;line-height:1.1;margin:16px 0 10px;letter-spacing:-.03em}.page h2{font-size:23px;line-height:1.15;margin:8px 0 12px;letter-spacing:-.02em}.page h3{font-size:16px;margin:0 0 6px}.subtitle{color:#576977;margin:0 0 28px}.hero{background:#182839;color:#fff;padding:34px;border-radius:12px;margin:28px 0}.hero h2{font-size:29px;color:#fff}.hero .small{color:#b9d8dd;font-size:12px}.lead{font-size:18px;line-height:1.55}.recommendations{display:grid;gap:12px;margin:16px 0 28px}.rec{display:grid;grid-template-columns:28px 1fr;gap:10px;align-items:start}.num{width:26px;height:26px;background:#00757c;color:white;border-radius:50%;display:grid;place-items:center;font-weight:800}.card{border:1px solid #d8e2e7;border-radius:10px;padding:15px 17px;margin:0 0 12px;break-inside:avoid}.tint{background:#eef7f7;border-color:#eef7f7}.dark{background:#182839;color:#fff;border:0}.muted{color:#576977}.small{font-size:12px}.vendor{padding:14px 16px;margin-bottom:9px}.vendor-head{display:flex;justify-content:space-between;gap:12px;align-items:baseline}.tag{color:#00757c;font-size:11px;font-weight:700}.columns{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.table-wrap{overflow-x:auto;margin:18px 0}.matrix{width:100%;border-collapse:collapse;font-size:11px;min-width:640px}.matrix th{background:#182839;color:#fff;padding:10px 6px}.matrix td{border-bottom:1px solid #d8e2e7;padding:12px 6px;text-align:center}.matrix td:first-child{text-align:left;font-weight:700;width:160px}.matrix tr:nth-child(even){background:#f8fafb}.plot{display:grid;grid-template-columns:minmax(0,1fr) 180px;gap:24px;align-items:center}.chart{position:relative;border:1px solid #d8e2e7;background:linear-gradient(90deg,transparent 49.8%,#e8eef1 50%,transparent 50.2%),linear-gradient(0deg,transparent 49.8%,#e8eef1 50%,transparent 50.2%),#fafcfc;aspect-ratio:1.1}.dot{position:absolute;width:18px;height:18px;border-radius:50%;display:grid;place-items:center;color:white;font-size:10px;font-weight:800;background:#00757c;transform:translate(-50%,50%)}.dot.current{background:#bb4334}.legend{font-size:12px}.legend div{margin:8px 0}.hmw{font-size:17px;line-height:1.5}.insight{display:grid;grid-template-columns:108px 1fr;gap:10px}.label{font-size:10px;color:#576977;font-weight:800;text-transform:uppercase;letter-spacing:.06em}.concept{min-height:170px}.forces{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.phase{min-height:150px}.source{margin:0 0 12px;font-size:12px}.source a{color:#006a71;word-break:break-word}.footer{position:absolute;bottom:28px;left:56px;right:56px;border-top:1px solid #d8e2e7;padding-top:8px;color:#576977;font-size:10px;display:flex;justify-content:space-between}.section-label{color:#00757c;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.1em;margin:20px 0 10px}@media(max-width:650px){.page{min-height:0;padding:38px 22px 56px}.page h1{font-size:28px}.columns,.forces{grid-template-columns:1fr}.plot{grid-template-columns:1fr}.toolbar{padding:10px 14px;font-size:12px}.footer{left:22px;right:22px}.hero{padding:23px}.insight{grid-template-columns:1fr;gap:4px}}@media print{body{background:white}.toolbar{display:none}.report{padding:0}.page{width:8.5in;height:11in;min-height:11in;margin:0;box-shadow:none;break-after:page}.page:last-child{break-after:auto}}
</style><style>.page .page-title{font-size:31px;line-height:1.1;margin:16px 0 10px;letter-spacing:-.03em}.strategy-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.strategy-grid .card{margin:0;padding:12px}.strategy-responses{display:grid;gap:7px}.strategy-response{display:grid;grid-template-columns:130px 1fr;gap:12px;border:1px solid #d8e2e7;border-radius:8px;padding:9px 11px;font-size:12px;line-height:1.4}.strategy-response strong{color:#00757c}@media(max-width:650px){.page .page-title{font-size:28px}.strategy-grid,.strategy-response{grid-template-columns:1fr}}</style></head><body><div class="toolbar"><strong>Competitive analysis | ${report.date}</strong><a href="./public-benefits-competitive-analysis.pdf" download>Download PDF</a></div><div id="root"></div><script>${script}</script></body></html>`;
await writeFile(htmlPath, html, 'utf8');
console.log(JSON.stringify({ pdfPath, htmlPath, pages: doc.getNumberOfPages(), pdfBytes: pdfBytes.length }));
