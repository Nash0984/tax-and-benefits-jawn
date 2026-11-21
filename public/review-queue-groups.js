import { h } from './shared.js';

export function groupQueueEntries(entries, keyFor) {
  const groups = new Map();
  for (const entry of entries) {
    const key = keyFor(entry);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return groups;
}

export function queueGroup(key, summary, entries, { open = false } = {}) {
  return h('details', { class: 'review-queue-group', 'data-queue-group': key, open },
    h('summary', {}, summary), entries);
}

export function openQueueGroups(container) {
  return new Set([...container.querySelectorAll('details[data-queue-group][open]')].map(({ dataset }) => dataset.queueGroup));
}
