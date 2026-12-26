const NULL_MEANS_UNKNOWN = /\ba null means that no source read says\b/i;

/**
 * Lists the parts of a rule's value that its sources leave open, so staff never read a blank as "none" or "no".
 * A null means different things in different tables, such as "not covered". It means unknown only where the rule says so.
 */
export function unsettledFields(record, version) {
  const found = [];
  const nullIsUnknown = NULL_MEANS_UNKNOWN.test(record.statement ?? '');
  (function read(value, field) {
    if (value === null) { if (nullIsUnknown) found.push({ field, state: 'unknown' }); }
    else if (value === 'sources_disagree') found.push({ field, state: 'sources disagree' });
    else if (typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        read(item, Array.isArray(value) ? `${field}[${key}]` : field ? `${field}.${key}` : key);
      }
    }
  })(version.value ?? {}, '');
  return found;
}
