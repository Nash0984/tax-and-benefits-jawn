import { element } from './application-view.js';

export function applicationConflict(settings, local, saved, { keepLocal, useSaved }) {
  const section = element('section', undefined, 'application-conflict');
  section.append(element('h3', saved.receipt ? 'This application was already filed' : 'Another page saved newer answers'));
  section.append(element('p', saved.receipt
    ? 'Your edits are still on this page. Open the saved receipt to see what was filed.'
    : 'Your edits are still on this page. Review the differences, then choose which answers to keep.'));
  if (!saved.receipt) {
    const differences = element('dl');
    for (const field of settings.fields ?? []) {
      const yourValue = local.answers?.[field.key] ?? '';
      const savedValue = saved.answers?.[field.key] ?? '';
      if (yourValue === savedValue) continue;
      differences.append(element('dt', field.label),
        element('dd', `On this page: ${yourValue || 'Not answered'}; saved elsewhere: ${savedValue || 'Not answered'}`));
    }
    const names = (codes = []) => codes.map((code) =>
      settings.availablePrograms.find((program) => program.code === code)?.name ?? code).join(', ') || 'None';
    if (names(local.programs) !== names(saved.programs)) {
      differences.append(element('dt', 'Selected programs'),
        element('dd', `On this page: ${names(local.programs)}; saved elsewhere: ${names(saved.programs)}`));
    }
    section.append(differences);
    const keep = element('button', 'Save my answers instead', 'application-retry');
    keep.type = 'button';
    keep.id = 'application-keep-local';
    keep.addEventListener('click', keepLocal);
    section.append(keep);
  }
  const use = element('button', saved.receipt ? 'Open saved receipt' : 'Use saved answers and discard my edits', 'application-retry');
  use.type = 'button';
  use.id = 'application-use-saved';
  use.addEventListener('click', useSaved);
  section.append(use);
  return section;
}
