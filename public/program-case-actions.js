import { api } from './shared.js';

const casePath = (id, applicant) => `/api/${applicant ? 'person/' : ''}program-cases/${encodeURIComponent(id)}`;
const hasPendingEvidence = (current) => (current.partnerEvidence || []).some((entry) =>
  !['approved', 'declined'].includes(String(entry.status || '').toLowerCase()));

export function createCaseActions({ getCase, applicant, withButton, setStatus, showAccessCode }) {
  const currentPath = () => casePath(getCase().id, applicant);
  return {
    saveFacts: (body, form) => withButton(form.querySelector('button[type="submit"]'),
      () => api(`${currentPath()}/facts`, { method: 'PUT', body }), 'Saving program facts…'),
    bindPolicy: (body, button) => withButton(button,
      () => api(`${currentPath()}/policy`, { method: 'POST', body }), 'Binding the active dated policy and resetting review state…'),
    evaluate: (body, button) => withButton(button,
      () => api(`${currentPath()}/evaluate`, { method: 'POST', body }), 'Checking named rules. This may take up to 30 seconds…'),
    decide: (body, button) => {
      if (!body.decision) { setStatus('Choose a staff decision.', true); return; }
      if (body.note.length < 10 || body.note.length > 1500) {
        setStatus('Enter a decision note between 10 and 1,500 characters.', true); return;
      }
      const current = getCase();
      if (body.decision !== 'request_information' && hasPendingEvidence(current)) {
        setStatus('Review pending partner evidence before recording a final decision.', true); return;
      }
      if (body.decision !== 'request_information' && (current.package?.manualRules || []).length && !body.manualRulesReviewed) {
        setStatus('Confirm review of the package’s manual rules before recording this decision.', true); return;
      }
      return withButton(button, () => api(`${currentPath()}/decision`, { method: 'POST', body }), 'Recording staff decision…');
    },
    submit: (body, button) => withButton(button,
      () => api(`${currentPath()}/submit`, { method: 'POST', body }), 'Forwarding the approved packet to the development adapter…'),
    attest: (body, button) => withButton(button,
      () => api(`${currentPath()}/file`, { method: 'POST', body }), 'Filing your information for staff review…'),
    requestInformation: (body, button) => withButton(button,
      () => api(`${currentPath()}/information-requests`, { method: 'POST', body }), 'Recording the information request…'),
    respondInformation: (requestId, body, button) => withButton(button,
      () => api(`${currentPath()}/information-requests/${encodeURIComponent(requestId)}/response`, { method: 'POST', body }), 'Sending the response for staff review…'),
    issueCode: (button) => withButton(button, async () => {
      const result = await api(`${currentPath()}/access-code`, { method: 'POST', body: {} });
      showAccessCode(result, getCase().id);
      return null;
    }, 'Issuing a one-time access code…'),
    reviewEvidence: (evidenceId, body, button) => withButton(button,
      () => api(`/api/program-cases/${encodeURIComponent(getCase().id)}/partner-evidence/${encodeURIComponent(evidenceId)}/review`,
        { method: 'POST', body }), 'Reviewing signed partner evidence…'),
  };
}
