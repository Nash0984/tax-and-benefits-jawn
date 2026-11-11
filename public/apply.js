import { api, ApiError, applyAgencyBranding, dollars, h, helpContactText } from './shared.js';

const app = document.getElementById('app');
const state = {
  step: 'find',
  applicationNumber: '',
  agencyName: 'the agency',
  method: '',
  found: null,
  lookupDone: false,
  right: 'yes',
  documents: [],
  uploading: false,
  error: '',
  signedIn: false,
};
const signOutButton = document.getElementById('applicant-sign-out');

function clearApplicant(message = '') {
  Object.assign(state, { step: 'find', applicationNumber: '', method: '', found: null, lookupDone: false, right: 'yes', documents: [], uploading: false, error: message, signedIn: false });
  signOutButton.hidden = true;
  render();
}

signOutButton.addEventListener('click', async () => {
  try {
    await api('/api/applicant/signout', { method: 'POST', body: {} });
    clearApplicant();
  } catch (error) {
    clearApplicant('Could not confirm sign-out. Close this browser tab and contact the agency if needed.');
    signOutButton.hidden = false;
  }
});

let lastActivity = Date.now();
for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, () => { lastActivity = Date.now(); }, { passive: true });
setInterval(() => {
  if (state.signedIn && Date.now() - lastActivity >= 15 * 60 * 1000) {
    clearApplicant('For your safety you were signed out after inactivity. Ask the agency for a new code.');
    api('/api/applicant/signout', { method: 'POST', body: {} }).catch(() => {});
  }
}, 30_000);

const STEP_NUMBER = { find: 0, choose: 1, 'review-auto': 2, docs: 2, send: 3, done: 3 };

function go(step) {
  state.step = step;
  state.error = '';
  render();
}

function fail(error) {
  if (error instanceof ApiError && error.code === 'applicant_sign_in_required') {
    clearApplicant('Your session ended. Ask the agency for a new access code to sign in again.');
    return;
  }
  state.error = error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
  state.uploading = false;
  render();
}

const errorBox = () => (state.error ? h('div', { class: 'message message-error', role: 'alert' }, h('strong', {}, state.error)) : null);

function progress() {
  const number = STEP_NUMBER[state.step];
  if (number === 0) return null;
  const names = { 1: 'choose how', 2: 'check', 3: 'send' };
  return h(
    'div',
    {},
    h('div', { class: 'progress', 'aria-hidden': 'true' }, [1, 2, 3].map((n) => h('span', { class: n <= number ? 'on' : '' }))),
    h('div', { class: 'step-label' }, `Step ${number} of 3: ${names[number]}`),
  );
}

const button = (label, { type = 'button', secondary = false, onclick, disabled = false } = {}) =>
  h('button', { type, class: secondary ? 'button button-secondary' : 'button', onclick, disabled }, label);

function findStep() {
  const input = h('input', { class: 'input input-wide', id: 'application-number', name: 'application', inputmode: 'numeric', autocomplete: 'off', value: state.applicationNumber, required: true, pattern: '[0-9]{3,12}' });
  const codeInput = h('input', { class: 'input input-wide', id: 'applicant-code', name: 'code', type: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: 'false', maxlength: 64, required: true, 'aria-describedby': 'code-hint' });
  const submit = button('Sign in to my application', { type: 'submit' });
  return h(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        submit.disabled = true;
        state.applicationNumber = input.value.trim();
        try {
          await api('/api/applicant/signin', { method: 'POST', body: { applicationNumber: state.applicationNumber, code: codeInput.value } });
          codeInput.value = '';
          state.signedIn = true;
          state.step = 'choose';
          signOutButton.hidden = false;
          lastActivity = Date.now();
          const application = await api(`/api/applications/${encodeURIComponent(state.applicationNumber)}`);
          if (!application.awaitingIncome) {
            go('done');
            return;
          }
          state.documents = [];
          go('choose');
        } catch (error) {
          fail(error);
        }
      },
    },
    h('h1', {}, 'Sign in to your application'),
    h('p', {}, 'Use the application number and one-time access code your agency gave you. A code works once and expires after 24 hours.'),
    h('div', { class: 'field' }, h('label', { for: 'application-number' }, 'Application number'), input, h('span', { class: 'hint' }, 'It has 3 to 12 digits. Example: 4826')),
    h('div', { class: 'field' }, h('label', { for: 'applicant-code' }, 'One-time access code'), codeInput, h('span', { class: 'hint', id: 'code-hint' }, 'Example format: ABCD-EFGH-JKMP. Spaces and dashes are optional. Contact the agency if you need a new code.')),
    errorBox(),
    submit,
  );
}

function chooseStep() {
  const choice = (value, title, text) =>
    h(
      'label',
      { class: 'choice' },
      h('input', {
        type: 'radio',
        name: 'how',
        value,
        checked: state.method === value,
        onchange: () => {
          state.method = value;
          state.error = '';
        },
      }),
      h('span', {}, h('span', { class: 'choice-title' }, title), h('span', { class: 'choice-text' }, text)),
    );
  return h(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        if (!state.method) {
          fail(new ApiError(400, 'choice', 'Choose one way to show your income.'));
          return;
        }
        if (state.method === 'docs') {
          go('docs');
          return;
        }
        try {
          const lookup = await api(`/api/applications/${state.applicationNumber}/income-lookup`, { method: 'POST', body: {} });
          state.found = lookup.found ? lookup : null;
          state.lookupDone = true;
          state.right = 'yes';
          go('review-auto');
        } catch (error) {
          fail(error);
        }
      },
    },
    h('h1', {}, 'How do you want to show your income?'),
    h('p', {}, 'We need to see what you earn from your job. Choose the way that is easier for you. You can change your mind before you send.'),
    h(
      'fieldset',
      {},
      h('legend', { class: 'visually-hidden' }, 'Choose how to show your income'),
      choice('auto', 'Check my income for me', 'We look up your pay from your employer. It takes about 2 minutes. You see what we found before it goes anywhere.'),
      choice('docs', 'Upload my pay stubs', 'Take photos of your recent pay stubs or choose files from your computer. A caseworker reads them. Have them ready.'),
    ),
    errorBox(),
    h('p', { class: 'section-note' }, `Authorized staff at ${state.agencyName} can review this test information. It does not establish eligibility or a real benefit. You can stop at any step.`),
    button(state.method === 'auto' ? 'Check my income' : state.method === 'docs' ? 'Add my pay stubs' : 'Continue to the next step', { type: 'submit' }),
  );
}

function reviewAutoStep() {
  if (!state.found) {
    return h(
      'div',
      { class: 'applicant-block' },
      h('h1', {}, 'We could not find your pay'),
      h('div', { class: 'message message-warning' }, h('strong', {}, 'No pay record matched your name.'), h('p', {}, 'You can upload your pay stubs instead.')),
      h('div', { class: 'button-row' }, button('Back', { secondary: true, onclick: () => go('choose') }), button('Upload pay stubs', { onclick: () => { state.method = 'docs'; go('docs'); } })),
    );
  }
  const radio = (value, label) =>
    h('label', { class: 'check' }, h('input', { type: 'radio', name: 'right', checked: state.right === value, onchange: () => { state.right = value; render(); } }), label);
  return h(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault();
        if (state.right === 'yes') go('send');
      },
    },
    h('h1', {}, 'Is this your pay?'),
    h('p', {}, 'We found one job that matches your name.'),
    h('dl', { class: 'pay-card' }, h('dt', {}, 'Employer'), h('dd', {}, state.found.employerName), h('dt', {}, 'Pay before taxes'), h('dd', { class: 'pay-figure' }, `${dollars(state.found.monthlyPay)} per month`)),
    h('fieldset', {}, h('legend', {}, 'Is this right?'), radio('yes', 'Yes, this is my pay'), radio('no', 'No, this is not right')),
    state.right === 'no'
      ? h('div', { class: 'message message-warning' }, h('p', {}, 'No problem. You can upload your pay stubs instead.'), button('Upload pay stubs', { onclick: () => { state.method = 'docs'; go('docs'); } }))
      : null,
    h('div', { class: 'button-row' }, button('Back', { secondary: true, onclick: () => go('choose') }), state.right === 'yes' ? button('Yes, review and send', { type: 'submit' }) : null),
  );
}

function docsStep() {
  const picker = h('input', {
    type: 'file',
    class: 'visually-hidden',
    id: 'pay-stub-files',
    accept: 'image/jpeg,image/png,application/pdf',
    multiple: true,
    onchange: async () => {
      const files = Array.from(picker.files ?? []);
      if (files.length === 0) return;
      state.uploading = true;
      state.error = '';
      render();
      for (const file of files) {
        try {
          await api(`/api/applications/${state.applicationNumber}/documents`, { method: 'POST', rawBody: file, headers: { 'x-file-name': encodeURIComponent(file.name) } });
        } catch (error) {
          state.error = `${file.name}: ${error instanceof ApiError ? error.message : 'could not be added.'}`;
          break;
        }
      }
      try {
        state.documents = (await api(`/api/applications/${state.applicationNumber}/documents`)).documents;
      } catch (error) {
        fail(error);
        return;
      }
      state.uploading = false;
      render();
    },
  });
  return h(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault();
        if (state.documents.length === 0) {
          fail(new ApiError(400, 'files', 'Add at least one pay stub to continue.'));
          return;
        }
        go('send');
      },
    },
    h('h1', {}, 'Add your pay stubs'),
    h('p', {}, 'Add your most recent pay stubs. Make sure your name, the dates and the pay amount are easy to read.'),
    picker,
    h('label', { class: 'button button-secondary', for: 'pay-stub-files', role: 'button' }, state.uploading ? 'Adding...' : 'Add a pay stub'),
    h('p', { class: 'section-note' }, 'Photos (JPG or PNG) or PDF files, up to 10 MB each.'),
    state.documents.length
      ? h('ul', { class: 'file-list' }, ...state.documents.map((document) => h('li', {}, h('span', {}, document.name), h('span', { class: 'ok' }, 'Added'))))
      : null,
    errorBox(),
    h('div', { class: 'button-row' }, button('Back', { secondary: true, onclick: () => go('choose') }), button('Review my pay stubs', { type: 'submit' })),
  );
}

function sendStep() {
  const summary =
    state.method === 'auto' && state.found
      ? `${state.found.employerName}: ${dollars(state.found.monthlyPay)} per month, found by the instant check`
      : `${state.documents.length} pay stub${state.documents.length === 1 ? '' : 's'} to be read by a caseworker`;
  return h(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        try {
          await api(`/api/applications/${state.applicationNumber}/income`, { method: 'POST', body: { method: state.method === 'auto' ? 'employer_record' : 'pay_statement' } });
          go('done');
        } catch (error) {
          fail(error);
        }
      },
    },
    h('h1', {}, 'Review and send'),
    h('div', { class: 'pay-card' }, h('dl', {}, h('dt', {}, 'Income you are sending'), h('dd', {}, summary))),
    h('p', { class: 'section-note' }, 'By sending, you say the information is true. A caseworker will look at it.'),
    errorBox(),
    h('div', { class: 'button-row' }, button('Back', { secondary: true, onclick: () => go(state.method === 'auto' ? 'review-auto' : 'docs') }), button('Send to my caseworker', { type: 'submit' })),
  );
}

function doneStep() {
  return h(
    'div',
    { class: 'applicant-block' },
    h('div', { class: 'message message-success' }, h('h1', {}, 'Income recorded in the demo'), h('p', {}, `Synthetic application ${state.applicationNumber}`)),
    h('h2', {}, 'What happens next'),
    h('p', {}, 'The record is available in this development app for staff review. No application was sent to a government authority. This flow does not send a text message or mail a decision letter.'),
    h('p', {}, 'To correct the test record, ask the person who supplied your access code and give your synthetic application number.'),
    h('a', { href: '/programs/' }, 'Find official program application options'),
  );
}

function render() {
  const steps = { find: findStep, choose: chooseStep, 'review-auto': reviewAutoStep, docs: docsStep, send: sendStep, done: doneStep };
  app.replaceChildren(
    h('div', { class: 'message message-warning', id: 'development-notice', role: 'note' },
      h('strong', {}, 'Development demo — synthetic data only'),
      h('p', {}, 'Do not enter real household or medical information or upload real pay stubs. This SNAP income-review demo does not submit a government application.')),
    ...[progress(), steps[state.step]()].filter(Boolean),
  );
  app.querySelector('h1')?.setAttribute('tabindex', '-1');
  app.querySelector('h1')?.focus({ preventScroll: true });
}

const session = await api('/api/session');
applyAgencyBranding(session);
state.agencyName = session.agencyName;
document.getElementById('agency-title').textContent = `${session.agencyName} Food Benefits`;
document.getElementById('help-line').textContent = helpContactText(session.helpPhone);
document.title = `${session.agencyName} Food Benefits: Apply`;

const fromAddress = new URLSearchParams(location.search).get('application');
if (fromAddress && /^[0-9]{3,12}$/.test(fromAddress)) state.applicationNumber = fromAddress;
try {
  const existing = await api('/api/applicant/session');
  if (existing.application) {
    state.applicationNumber = existing.application.applicationNumber;
    state.signedIn = true;
    signOutButton.hidden = false;
    const application = await api(`/api/applications/${state.applicationNumber}`);
    state.documents = (await api(`/api/applications/${state.applicationNumber}/documents`)).documents;
    state.step = application.awaitingIncome ? 'choose' : 'done';
  }
} catch (error) {
  fail(error);
}
render();
