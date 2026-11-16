import { h } from '/shared.js';

export function text(value, fallback = '—') {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

export function dateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function notice(message, kind = 'error') {
  return h('div', {
    class: `owner-notice owner-notice-${kind}`,
    role: kind === 'error' ? 'alert' : 'status',
    'aria-live': kind === 'error' ? 'assertive' : 'polite',
    tabindex: '-1',
  }, message);
}

export function labelledField(label, control, hint, id) {
  return h('div', { class: 'field owner-source-field' },
    h('label', { for: id }, label),
    control,
    hint ? h('span', { class: 'hint' }, hint) : null);
}
