// A list to scan: each thing gets one short line, and the rest shows when a person opens it.
import { h } from './shared.js';

/** One row that opens. `note` sits beside the title and `value` at the end of the line. */
export const foldRow = (title, { note, value, open = false } = {}, ...body) => h('details', { class: 'fold', open },
  h('summary', {}, h('span', {}, h('span', { class: 'fold-title' }, title), note ? h('span', { class: 'fold-note' }, ` ${note}`) : null),
    value ? h('span', { class: 'fold-value' }, value) : null),
  h('div', { class: 'fold-body' }, body));

/** Turns a titled section into a row. Its own heading becomes the line a person reads and opens. */
export function foldSection(section, { value, open = false } = {}) {
  const heading = section.querySelector('h2, h3');
  if (!heading) return section;
  const head = heading.parentElement;
  heading.classList.add('fold-title');
  const summary = h('summary', {}, heading, value ? h('span', { class: 'fold-value' }, value) : null);
  if (head !== section && !head.childNodes.length) head.remove();
  const body = h('div', { class: 'fold-body' });
  body.append(...section.childNodes);
  section.append(h('details', { class: 'fold', open }, summary, body));
  return section;
}

/** A titled list of rows. Rows that are missing are left out, and an empty list is not shown. */
export function foldList(title, rows, className = '') {
  const shown = rows.filter(Boolean);
  if (!shown.length) return null;
  return h('section', { class: `fold-group ${className}`.trim() }, title ? h('h2', { class: 'fold-group-title' }, title) : null,
    h('div', { class: 'folds' }, shown));
}

/** Opens every closed row around an element, so that it can be scrolled to and focused. */
export function reveal(element) {
  for (let row = element?.closest('details:not([open])'); row; row = row.parentElement?.closest('details:not([open])')) row.open = true;
  return element;
}
