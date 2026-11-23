import { api, ApiError, applyAgencyBranding, dollars, h, helpContactText } from './shared.js';

const app = document.getElementById('app');
const state = {
  step: 'find',
  applicationNumber: '',
  agencyName: 'the agency',
  method: '',
  found: null,
  verification: null,
  consentId: null,
  consentMode: null,
  consentNotices: {},
  consentNoticeIds: {},
  lookupDone: false,
  right: 'yes',
  documents: [],
  uploading: false,
  error: '',
  signedIn: false,
  residentMode: false,
};
const signOutButton = document.getElementById('applicant-sign-out');

function readConsentState(application) {
  state.consentNotices = application.incomeConsentNotices ?? {};
  state.consentNoticeIds = application.incomeConsentNoticeIds ?? {};
  state.latestConsent = application.latestIncomeConsent;
  state.submittedSourceMode = application.incomeSourceMode;
  const consent = application.latestIncomeConsent;
  state.consentId = consent && !consent.revoked ? consent.id : null;
  state.consentMode = consent && !consent.revoked ? consent.sourceMode : null;
}

function clearApplicant(message = '') {
  Object.assign(state, {
    step: 'find', applicationNumber: '', method: '', found: null, verification: null,
    consentId: null, consentMode: null, consentNotices: {}, consentNoticeIds: {}, lookupDone: false,
    right: 'yes', documents: [], uploading: false, error: message, signedIn: false,
  });
  signOutButton.hidden = true;
  render();
}

signOutButton.addEventListener('click', async () => {
  if (state.residentMode) {
    window.location.assign('/resident');
    return;
  }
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
  const names = { 1: 'choose a source', 2: 'review', 3: 'send to staff' };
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
          state.consentNotices = application.incomeConsentNotices ?? {};
          state.consentNoticeIds = application.incomeConsentNoticeIds ?? {};
          readConsentState(application);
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
  const sourceMode = state.method === 'auto' ? 'synthetic_payroll' : 'uploaded_document';
  const consentText = h('p', { class: 'section-note' }, state.method
    ? (state.consentNotices[sourceMode] ?? 'Review the SNAP income data notice before continuing.')
    : 'Choose a source to review its SNAP-specific consent notice.');
  const consentCheckbox = h('input', {
    type: 'checkbox',
    id: 'income-consent',
    checked: state.consentId !== null && state.consentMode === sourceMode,
    disabled: !state.method,
  });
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
          const selectedMode = value === 'auto' ? 'synthetic_payroll' : 'uploaded_document';
          consentCheckbox.disabled = false;
          consentCheckbox.checked = state.consentId !== null && state.consentMode === selectedMode;
          consentText.textContent = state.consentNotices[selectedMode] ?? 'Review the SNAP income data notice before continuing.';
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
        const selectedSourceMode = state.method === 'auto' ? 'synthetic_payroll' : 'uploaded_document';
        if (!(state.consentId && state.consentMode === selectedSourceMode)) {
          if (!consentCheckbox.checked) {
            fail(new ApiError(400, 'income_consent_required', 'Review and accept the SNAP income notice to continue.'));
            return;
          }
          try {
            const consent = await api(`/api/applications/${state.applicationNumber}/income-consent`, {
              method: 'POST',
              body: {
                accepted: true,
                sourceMode: selectedSourceMode,
                noticeId: state.consentNoticeIds[selectedSourceMode],
              },
            });
            state.consentId = consent.consentId;
            state.consentMode = consent.sourceMode;
          } catch (error) {
            if (error instanceof ApiError && error.code === 'income_notice_changed') {
              const updated = await api(`/api/applications/${state.applicationNumber}`);
              state.consentNotices = updated.incomeConsentNotices;
              state.consentNoticeIds = updated.incomeConsentNoticeIds;
              state.consentId = null;
              state.consentMode = null;
            }
            fail(error);
            return;
          }
        }
        if (state.method === 'docs') {
          go('docs');
          return;
        }
        try {
          const lookup = await api(`/api/applications/${state.applicationNumber}/income-lookup`, {
            method: 'POST',
            body: { consentId: state.consentId },
          });
          state.found = lookup.found ? lookup : null;
          state.verification = lookup.verification ?? null;
          state.lookupDone = true;
          state.right = 'yes';
          go('review-auto');
        } catch (error) {
          fail(error);
        }
      },
    },
    h('h1', {}, 'How would you like to share your pay information?'),
    h('p', {}, 'This development version uses example records and files. It is not connected to an employer or payroll company.'),
    h(
      'fieldset',
      {},
      h('legend', { class: 'visually-hidden' }, 'Choose how to share your pay information'),
      choice('auto', 'Use an example pay record', 'Review the example amount before sharing it with staff.'),
      choice('docs', 'Upload an example pay document', 'Use a fictional document only. If document-reading AI is enabled, the consent notice names it; staff must check the results.'),
    ),
    h(
      'div',
      { class: 'consent-panel' },
      h('label', { class: 'check', for: 'income-consent' }, consentCheckbox, 'I agree to this use for SNAP:'),
      consentText,
    ),
    errorBox(),
    h('p', { class: 'section-note' }, `Authorized staff at ${state.agencyName} can review this SNAP information. A match does not decide eligibility or award benefits.`),
    h('div', { class: 'button-row' },
      button(state.method === 'auto' ? 'Check test source' : state.method === 'docs' ? 'Add test file' : 'Continue to the next step', { type: 'submit' }),
      state.consentId
        ? button('Withdraw consent', {
          secondary: true,
          onclick: async () => {
            try {
              await api(`/api/applications/${state.applicationNumber}/income-consent/revoke`, {
                method: 'POST',
                body: { consentId: state.consentId },
              });
              state.consentId = null;
              state.consentMode = null;
              state.error = 'Consent withdrawn. Review the notice again before using an income source.';
              render();
            } catch (error) {
              fail(error);
            }
          },
        })
        : null,
    ),
  );
}

function reviewAutoStep() {
  if (!state.found) {
    return h(
      'div',
      { class: 'applicant-block' },
      h('h1', {}, 'No example pay record was found'),
      h('div', { class: 'message message-warning' }, h('strong', {}, 'There is no example pay record for this application.'), h('p', {}, 'You can upload an example document instead.')),
      h('div', { class: 'button-row' }, button('Back', { secondary: true, onclick: () => go('choose') }), button('Upload an example document', { onclick: () => { state.method = 'docs'; go('choose'); } })),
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
    h('h1', {}, 'Does this pay information look right?'),
    h('p', {}, 'This example record comes from the development system, not your employer or payroll company.'),
    h('dl', { class: 'pay-card' },
      h('dt', {}, 'Source record'), h('dd', {}, state.found.source.recordId),
      h('dt', {}, 'Employer label'), h('dd', {}, state.found.employerName),
      h('dt', {}, 'Monthly gross income'), h('dd', { class: 'pay-figure' }, `${dollars(state.found.monthlyPay)} per month`),
      h('dt', {}, 'Income period'), h('dd', {}, `${state.found.source.periodStart} to ${state.found.source.periodEnd}`),
      h('dt', {}, 'Comparison with what you reported'), h('dd', {}, state.verification.status === 'verified' ? 'The example amount matches what you reported' : state.verification.status === 'conflict' ? 'The amounts differ; staff must review them' : 'Staff must review this information'),
    ),
    h('fieldset', {}, h('legend', {}, 'Is this right?'), radio('yes', 'Yes, this is my pay'), radio('no', 'No, this is not right')),
    state.right === 'no'
      ? h('div', { class: 'message message-warning' }, h('p', {}, 'You can upload an example document instead.'), button('Upload an example document', { onclick: () => { state.method = 'docs'; go('choose'); } }))
      : null,
    h('div', { class: 'button-row' }, button('Back', { secondary: true, onclick: () => go('choose') }), state.right === 'yes' ? button('Continue to review', { type: 'submit' }) : null),
  );
}

function docsStep() {
  const picker = h('input', {
    type: 'file',
    class: 'visually-hidden',
    id: 'pay-stub-files',
    'aria-label': 'Choose an example pay document',
    accept: 'image/jpeg,image/png,application/pdf',
    multiple: true,
    disabled: state.uploading,
    onchange: async () => {
      const files = Array.from(picker.files ?? []);
      if (files.length === 0) return;
      state.uploading = true;
      state.error = '';
      render();
      for (const file of files) {
        try {
          await api(`/api/applications/${state.applicationNumber}/documents`, {
            method: 'POST',
            rawBody: file,
            headers: {
              'x-file-name': encodeURIComponent(file.name),
              'x-income-consent-id': state.consentId ?? '',
            },
          });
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
    h('p', {}, 'Use a fictional pay document only. If document-reading AI is enabled, it may suggest amounts; a caseworker must check the document and confirm the monthly amount.'),
    picker,
    button(state.uploading ? 'Adding documents…' : 'Choose example pay documents', {
      secondary: true,
      disabled: state.uploading,
      onclick: () => picker.click(),
    }),
    h('p', { class: 'section-note' }, 'Add a photo (JPG or PNG) or PDF, up to 10 MB each. The file is stored in this agency’s separate development records.'),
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
      ? `${dollars(state.found.monthlyPay)} per month from example record ${state.found.source.recordId}`
      : `${state.documents.length} example document${state.documents.length === 1 ? '' : 's'} for staff review`;
  return h(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        try {
          await api(`/api/applications/${state.applicationNumber}/income`, {
            method: 'POST',
            body: {
              method: state.method === 'auto' ? 'employer_record' : 'pay_statement',
              consentId: state.consentId,
            },
          });
          readConsentState(await api(`/api/applications/${state.applicationNumber}`));
          go('done');
        } catch (error) {
          fail(error);
        }
      },
    },
    h('h1', {}, 'Review the information before sending'),
    h('div', { class: 'pay-card' }, h('dl', {}, h('dt', {}, 'Pay information for staff review'), h('dd', {}, summary))),
    h('p', { class: 'section-note' }, 'Confirm this is example information before sending. A staff member reviews it; this step does not decide eligibility or award benefits.'),
    errorBox(),
    h('div', { class: 'button-row' }, button('Back', { secondary: true, onclick: () => go(state.method === 'auto' ? 'review-auto' : 'docs') }), button('Send to my caseworker', { type: 'submit' })),
  );
}

function ongoingConsentPanel() {
  const mode = state.submittedSourceMode;
  if (!mode) return null;
  const latest = state.latestConsent;
  const accepted = latest && !latest.revoked && latest.current;
  const checkbox = h('input', { type: 'checkbox', id: 'renew-income-consent', required: true });
  return h('section', { class: 'section consent-panel', 'aria-labelledby': 'ongoing-consent-heading' },
    h('h2', { id: 'ongoing-consent-heading' }, 'Income-processing permission'),
    h('p', {}, state.consentNotices[mode]),
    h('p', {}, accepted ? 'Your current notice is accepted.' : latest?.revoked
      ? 'Permission has been withdrawn. Further model processing is blocked.' : 'Review and accept the current provider notice before further model processing.'),
    !accepted ? h('form', { onsubmit: async (event) => {
      event.preventDefault();
      try {
        await api(`/api/applications/${state.applicationNumber}/income-consent`, { method: 'POST',
          body: { accepted: checkbox.checked, sourceMode: mode, noticeId: state.consentNoticeIds[mode] } });
        readConsentState(await api(`/api/applications/${state.applicationNumber}`));
        state.error = '';
        render();
      } catch (error) {
        readConsentState(await api(`/api/applications/${state.applicationNumber}`));
        fail(error);
      }
    } }, h('label', { for: 'renew-income-consent' }, checkbox, ' I accept the current SNAP income-processing notice.'),
    button('Accept current notice', { type: 'submit' })) : null,
    latest && !latest.revoked ? button('Withdraw processing permission', { secondary: true, onclick: async () => {
      try {
        await api(`/api/applications/${state.applicationNumber}/income-consent/revoke`, { method: 'POST', body: { consentId: latest.id } });
        readConsentState(await api(`/api/applications/${state.applicationNumber}`));
        state.error = '';
        render();
      } catch (error) { fail(error); }
    } }) : null,
    h('p', { class: 'section-note' }, 'If you withdraw permission, the system stops new AI requests and tries to cancel requests still running. It cannot undo information already sent or remove existing case and audit records.'),
    errorBox());
}

function doneStep() {
  const nextStep = state.residentMode
    ? h('p', {}, 'Return to your applications to review other linked records.')
    : h('p', {}, 'If any detail is wrong, contact the agency and give them your application number.');
  return h(
    'div',
    { class: 'applicant-block' },
    h('div', { class: 'message message-success' }, h('h1', {}, 'Your pay information was saved for staff review'), h('p', {}, `Application number: ${state.applicationNumber}`)),
    h('h2', {}, 'What happens next'),
    h('p', {}, 'Your information is saved here with this SNAP application for staff review. To apply for SNAP, follow the official instructions for your jurisdiction in the program directory. This step does not send a decision letter or text message.'),
    nextStep,
    ongoingConsentPanel(),
    h('a', { href: '/programs/' }, 'Find the official SNAP application and other program steps'),
  );
}

function render() {
  const steps = { find: findStep, choose: chooseStep, 'review-auto': reviewAutoStep, docs: docsStep, send: sendStep, done: doneStep };
  app.replaceChildren(
    h('div', { class: 'message message-warning', id: 'development-notice', role: 'note' },
      h('strong', {}, 'Development version: use example information only'),
      h('p', {}, 'Do not enter real household, medical, or pay information, or upload real pay documents. This version uses example records; it is not connected to an employer or an official filing system.')),
    ...[progress(), steps[state.step]()].filter(Boolean),
  );
  app.querySelector('h1')?.setAttribute('tabindex', '-1');
  app.querySelector('h1')?.focus({ preventScroll: true });
}

const session = await api('/api/session');
applyAgencyBranding(session, { pageLabel: 'Benefits application' });
state.agencyName = session.agencyName;
document.getElementById('help-line').textContent = helpContactText(session.helpPhone);

const query = new URLSearchParams(location.search);
const residentApplication = query.get('residentApplication');
const fromAddress = query.get('application');
if (fromAddress && /^[0-9]{3,12}$/.test(fromAddress)) state.applicationNumber = fromAddress;
try {
  const linkedNumber = residentApplication && /^[0-9]{3,12}$/.test(residentApplication)
    ? residentApplication : null;
  const existing = linkedNumber ? { application: { applicationNumber: linkedNumber } } : await api('/api/applicant/session');
  if (existing.application) {
    state.applicationNumber = existing.application.applicationNumber;
    state.signedIn = true;
    signOutButton.hidden = false;
    if (linkedNumber) {
      state.residentMode = true;
      signOutButton.textContent = 'Return to your applications';
    }
    const application = await api(`/api/applications/${state.applicationNumber}`);
    state.consentNotices = application.incomeConsentNotices ?? {};
    state.consentNoticeIds = application.incomeConsentNoticeIds ?? {};
    readConsentState(application);
    state.documents = (await api(`/api/applications/${state.applicationNumber}/documents`)).documents;
    state.step = application.awaitingIncome ? 'choose' : 'done';
  }
} catch (error) {
  fail(error);
}
render();
