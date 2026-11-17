import { api, applyAgencyBranding, h, requireStaff, wireSignOut } from './shared.js';

const loading = document.getElementById('support-loading');
const page = document.getElementById('support-page');
const root = document.getElementById('support-content');
const notice = document.getElementById('support-notice');
const state = { session: null, data: null, detail: null, replyContent: null, replyExpiryTimer: null, busy: false, loading: false, view: 'overview', filter: 'all', search: '', contactSearch: '', contactChannel: 'all', guidanceEditor: null };
const labels = {
  category: { general: 'General', private_case: 'Private case', legal_notice: 'Legal notice' },
  queue: { general: 'General', casework: 'Casework', notices: 'Notices', escalation: 'Escalation' },
  status: { open: 'Open', awaiting_human: 'Awaiting a person', escalated: 'Escalated', resolved: 'Resolved' },
  channel: { email: 'Email', sms: 'SMS', chat: 'Chat', phone: 'Phone', mail: 'Mail' },
  language: { en: 'English', es: 'Spanish', fr: 'French', other: 'Other' },
  accessibility: { standard: 'Standard', large_print: 'Large print', screen_reader: 'Screen reader', relay: 'Relay' },
  outcome: { simulated_received: 'Simulated received', simulated_delivered: 'Simulated delivered', failed: 'Failed', unknown: 'Unknown', practice_only: 'Practice only', verified_provider_event: 'Verified provider event' },
  callState: { practice_connected: 'Practice call active', practice_held: 'Practice call on hold', practice_ended: 'Practice call ended' },
  event: { created: 'Interaction created', verified: 'Verification attested', message: 'Template interaction recorded', inbound: 'Inbound simulation recorded', provider_received: 'Provider reply received', outbound: 'Outbound simulation recorded', assign: 'Assigned', assigned: 'Assigned', handoff: 'Handed off', escalate: 'Escalated', escalated: 'Escalated', resolve: 'Resolved', resolved: 'Resolved', reopen: 'Reopened', reopened: 'Reopened', preferences: 'Preferences updated', call_start: 'Practice call started', call_hold: 'Practice call put on hold', call_resume: 'Practice call resumed', call_warm_transfer: 'Practice call warm-transferred', call_end: 'Practice call ended', callback_scheduled: 'Practice callback reminder scheduled', callback_cancelled: 'Practice callback reminder cancelled' },
};
const weekdayNames = [{ value: 1, label: 'Monday' }, { value: 2, label: 'Tuesday' }, { value: 3, label: 'Wednesday' }, { value: 4, label: 'Thursday' }, { value: 5, label: 'Friday' }, { value: 6, label: 'Saturday' }, { value: 0, label: 'Sunday' }];
const CALL_SCRIPTS = [
  { title: 'Opening and scope', steps: ['Introduce yourself and your role.', 'Ask how you can help with general information.', 'Do not promise a case action or result.'] },
  { title: 'Privacy check', steps: ['Use the agency-approved identity and authority process before discussing private case details.', 'If verification is unavailable or incomplete, pause case-specific discussion.', 'Do not ask callers to disclose credentials or full sensitive identifiers in these support tools.'] },
  { title: 'Human handoff', steps: ['Explain that another staff member is needed.', 'Confirm the receiving staff member before transferring ownership.', 'Do not place or transfer a real call from this practice screen.'] },
  { title: 'Closing', steps: ['Summarize the next responsible staff action without repeating private details.', 'Confirm the caller knows the agency-approved way to follow up.', 'Record only an approved, minimal outcome.'] },
];
const SUPPORT_FAQ = [
  { question: 'Can these support tools change a case or make an eligibility decision?', answer: 'No. These tools support staff routing and practice only; they do not make or change case decisions.' },
  { question: 'Are these phone controls live or recorded?', answer: 'No. They update synthetic practice state only. No phone provider is connected, and audio and transcripts are not captured.' },
  { question: 'Where are approved benefit answers?', answer: 'Use the approved, source-linked agency guidance above when it covers the question. Otherwise consult current jurisdiction-specific references; generic examples are not policy.' },
  { question: 'Can I enter a caller number or case details?', answer: 'No. These tools reject destinations and free-text case details. Use only the fictional fixtures and approved fields.' },
];
const option = (value, text, selected = false, disabled = false) => h('option', { value, selected, disabled }, text);
const field = (label, control, hint) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
const button = (text, handler, className = 'support-button', disabled = false) => h('button', { type: 'button', class: className, onclick: handler, disabled: disabled || state.busy }, text);
const chip = (text, modifier = '') => h('span', { class: `support-chip ${modifier}`.trim() }, text);
const textVal = (obj, key) => labels[key]?.[obj?.[key]] || obj?.[key] || '—';
const isAdmin = () => state.session?.user?.role === 'admin';
const interactionTitle = (item) => item.source === 'provider_inbound'
  ? `Verified inbound · ${item.provider || 'provider'}`
  : item.contactLabel || 'Synthetic interaction';

function showNotice(kind, title, message, retry) {
  const items = [h('strong', {}, title), h('p', {}, message)];
  if (retry) items.push(button('Try again', retry, 'support-button support-button-secondary'));
  notice.replaceChildren(h('div', { class: `message message-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, ...items));
  notice.focus();
}
function clearNotice() { notice.replaceChildren(); }
function setBusy(value) { state.busy = value; render(); }
function dateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
function safeName(staffId) {
  return state.data?.staff?.find((person) => String(person.id) === String(staffId))?.displayName || (staffId ? `Staff ${staffId}` : 'Unassigned');
}
async function loadSupportData() {
  const data = await api('/api/support');
  const liveContactApprovalHistory = isAdmin()
    ? await api('/api/support/live-contact-approval-history')
    : [];
  return { ...data, liveContactApprovalHistory };
}
function pushInteraction(id) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('id', id);
  else url.searchParams.delete('id');
  window.history.pushState({}, '', url);
  if (id) loadDetail(id);
  else { state.detail = null; state.view = 'overview'; render(); }
}
window.addEventListener('popstate', () => {
  const id = new URLSearchParams(window.location.search).get('id');
  if (id) loadDetail(id); else { state.detail = null; state.view = 'overview'; render(); }
});

async function loadWorkspace() {
  state.loading = true;
  render();
  try {
    state.data = await loadSupportData();
    state.loading = false;
    clearNotice();
    const id = new URLSearchParams(window.location.search).get('id');
    if (id) await loadDetail(id);
    else render();
  } catch (error) {
    state.loading = false;
    root.replaceChildren(h('section', { class: 'support-card support-error-page', role: 'alert' },
      h('span', { class: 'support-eyebrow' }, 'Support tools unavailable'),
      h('h1', {}, 'Support tools could not be opened'),
      h('p', { class: 'support-muted' }, error.message || 'Try again in a moment.'),
      button('Retry loading support tools', loadWorkspace, 'support-button support-button-secondary')));
    showNotice('error', 'Access or connection issue', error.message || 'The support service did not respond.');
  }
}
async function loadDetail(id) {
  state.detail = null;
  if (state.replyContent?.interactionId !== id) {
    state.replyContent = null;
    clearTimeout(state.replyExpiryTimer);
    state.replyExpiryTimer = null;
  }
  state.view = 'detail';
  render();
  try {
    state.detail = await api(`/api/support/interactions/${encodeURIComponent(id)}`);
    state.view = 'detail';
    clearNotice();
    render();
  } catch (error) {
    state.detail = null;
    state.view = 'overview';
    root.replaceChildren(h('section', { class: 'support-card support-error-page', role: 'alert' },
      h('span', { class: 'support-eyebrow' }, 'Interaction unavailable'),
      h('h1', {}, 'No interaction details are shown'),
      h('p', { class: 'support-muted' }, error.message || 'This record could not be loaded.'),
      button('Return to queue', () => pushInteraction(null), 'support-button support-button-secondary'),
      button('Retry this interaction', () => loadDetail(id), 'support-link-button')));
    showNotice('error', 'Interaction could not be loaded', error.message || 'No detail has been retained on screen.');
  }
}

function banner() {
  const policy = state.data?.policy;
  const mode = state.data?.mode === 'synthetic';
  const providers = state.data?.communications?.providers || {};
  const providerStatus = (status) => ({
    connected: 'Connection verified',
    configured_unverified: 'Key saved; connection not verified',
    not_configured: 'Not connected',
    not_connected: 'Not connected',
    not_applicable: 'Not applicable',
    unavailable: 'Status unavailable',
  })[status] || 'Status unavailable';
  return h('div', { class: 'support-layout' },
    h('aside', { class: 'support-rail', 'aria-label': 'Support navigation and safety' },
      h('section', { class: 'support-brand-card' },
        h('span', { class: 'eyebrow' }, 'Agency support tools'),
        h('h2', {}, state.data?.agencyName || state.session?.agencyName || 'Support'),
        h('p', {}, 'Shared queue for agency support and follow-up.')),
      h('nav', { class: 'support-nav', 'aria-label': 'Support tools' },
        navButton('Overview & queue', 'overview'),
        navButton('Contact center', 'contact-center'),
        navButton('Appointments', 'appointments'),
        navButton('Scripts & FAQ', 'guidance'),
        navButton('Compliance', 'compliance'),
        navButton('Performance', 'performance'),
        ...(state.data?.canConfigure && isAdmin() ? [navButton('Support settings', 'policy')] : [])),
      h('section', { class: 'support-safety', 'aria-label': 'Development environment' },
        h('strong', {}, mode ? 'Development environment' : 'No live contact'),
        h('p', {}, 'Records contain fictional information. Live contact is not enabled in these support tools.'),
        h('details', { class: 'support-safety-details' },
          h('summary', {}, 'Provider and delivery details'),
          h('p', {}, `Email provider: ${providerStatus(providers.email?.status)}; staff invitations only.`),
          h('p', {}, `SMS: ${providerStatus(providers.sms?.status)}. Voice: ${providerStatus(providers.voice?.status)}.`),
          h('p', {}, 'Email, SMS, chat, voice, and postal-mail queue items are synthetic. Live delivery and calls are disabled. Audio and transcripts are not captured; notices are not mailed.'),
          policy ? h('p', { class: 'support-hours' }, `Hours shown in ${policy.timeZone}: ${shortDays(policy.days)} · ${policy.opens}–${policy.closes}`) : null))));
}
function navButton(title, view) {
  return h('button', { type: 'button', class: 'support-nav-link', 'aria-current': state.view === view ? 'page' : null, onclick: () => { state.view = view; state.detail = null; render(); } }, title);
}
function shortDays(days = []) { return weekdayNames.filter((day) => days.includes(day.value)).map((day) => day.label.slice(0, 3)).join(', ') || 'No days set'; }
function topHead(title, subtitle, actions = []) {
  return h('section', { class: 'support-workspace-head' },
    h('div', {}, h('span', { class: 'support-eyebrow' }, 'Shared support / synthetic environment'), h('h1', {}, title), h('p', {}, subtitle)),
    actions.length ? h('div', { class: 'support-head-actions' }, ...actions) : null);
}
function counts() {
  const rows = state.data?.interactions || [];
  const count = (status) => rows.filter((item) => item.status === status).length;
  return h('div', { class: 'support-metrics', 'aria-label': 'Queue summary' },
    metric('All interactions', rows.length), metric('Open', count('open')), metric('Awaiting a person', count('awaiting_human')), metric('Escalated', count('escalated')));
}
function metric(label, value) { return h('div', { class: 'support-metric' }, h('span', {}, label), h('strong', {}, String(value))); }
function createForm() {
  const form = h('form', { class: 'support-card', onsubmit: async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const body = {
      channel: data.get('channel'), category: data.get('category'), language: data.get('language'),
      accessibility: data.get('accessibility'), contactFixture: data.get('contactFixture'),
    };
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      const detail = await api('/api/support/interactions', { method: 'POST', body });
      if (detail?.id) {
        state.data.interactions = [detail, ...(state.data.interactions || [])];
        state.detail = detail;
        state.view = 'detail';
        pushInteraction(detail.id);
      } else {
        await loadWorkspace();
      }
    } catch (error) { showNotice('error', 'Could not create interaction', error.message || 'Try again.'); submit.disabled = false; }
  } },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Start a synthetic interaction'), h('p', {}, 'No real contact details or message text are collected.'))),
    h('div', { class: 'support-panel-warning' }, 'Credentials and applicant codes are blocked here. Use the dedicated ', h('a', { href: '/caseworker.html#code-delivery' }, 'applicant code workflow'), ' for code delivery.'),
    h('div', { class: 'support-form-grid' },
      field('Channel', h('select', { class: 'input', id: 'new-channel', name: 'channel', required: true }, ...(state.data.channels || []).map((item) => option(item, textVal({ channel: item }, 'channel'))))),
      field('Category', h('select', { class: 'input', id: 'new-category', name: 'category', required: true },
        option('general', 'General'), option('private_case', 'Private case'), option('legal_notice', 'Legal notice'))),
      field('Language', h('select', { class: 'input', id: 'new-language', name: 'language', required: true }, ...Object.entries(labels.language).map(([value, label]) => option(value, label)))),
      field('Accessibility', h('select', { class: 'input', id: 'new-accessibility', name: 'accessibility', required: true }, ...Object.entries(labels.accessibility).map(([value, label]) => option(value, label)))),
      field('Synthetic contact fixture', h('select', { class: 'input', id: 'new-fixture', name: 'contactFixture', required: true },
        option('none', 'No contact fixture'), option('email_fixture', 'Synthetic email fixture'), option('phone_fixture', 'Synthetic phone fixture'), option('mail_fixture', 'Synthetic mail fixture')),
        'Fixtures do not connect to a real person.'),
    ),
    h('div', { class: 'support-actions' }, h('button', { type: 'submit', class: 'support-button' }, 'Create interaction'), button('Cancel', () => { state.createOpen = false; render(); }, 'support-button support-button-secondary')));
  return form;
}
function queuePanel() {
  let rows = state.data?.interactions || [];
  if (state.filter !== 'all') rows = rows.filter((item) => item.status === state.filter);
  if (state.search.trim()) {
    const query = state.search.trim().toLowerCase();
    rows = rows.filter((item) => `${item.contactLabel || ''} ${item.id || ''} ${item.category || ''} ${item.queue || ''}`.toLowerCase().includes(query));
  }
  const search = h('input', { class: 'input input-wide', id: 'queue-search', type: 'search', value: state.search, placeholder: 'Find by label or record ID', 'aria-label': 'Search interaction queue' });
  search.addEventListener('input', () => { state.search = search.value; render(); document.getElementById('queue-search')?.focus(); });
  const filter = h('select', { class: 'input', id: 'queue-filter', 'aria-label': 'Filter queue by status' },
    option('all', 'All statuses', state.filter === 'all'),
    ...Object.entries(labels.status).map(([value, label]) => option(value, label, state.filter === value)));
  filter.addEventListener('change', () => { state.filter = filter.value; render(); });
  const list = rows.length ? h('div', { class: 'support-record-list' }, ...rows.map(recordRow)) :
    h('div', { class: 'support-empty' },
      h('strong', {}, (state.data.interactions || []).length ? 'No matches in this view' : 'The support queue is clear'),
      h('p', {}, (state.data.interactions || []).length ? 'Adjust your status filter or search term.' : 'Create a synthetic interaction to rehearse a safe, template-based support flow.'),
      !(state.data.interactions || []).length ? button('Create synthetic interaction', () => { state.createOpen = true; render(); }) : null);
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Interaction queue'), h('p', {}, `${rows.length} ${rows.length === 1 ? 'record' : 'records'} in this view`)), button('Refresh', loadWorkspace, 'support-button support-button-secondary')),
    h('div', { class: 'support-toolbar' }, field('Search', search), field('Status', filter)),
    list);
}
function recordRow(item) {
  const sensitive = item.category !== 'general';
  return h('article', { class: 'support-record' },
    h('div', {},
      h('div', { class: 'support-record-title' }, h('span', {}, interactionTitle(item)), chip(textVal(item, 'status'), item.status === 'escalated' ? 'support-chip-warn' : item.status === 'resolved' ? 'support-chip-good' : ''), sensitive ? chip('Verification required', 'support-chip-warn') : null),
      h('div', { class: 'support-record-meta' }, h('span', {}, `${textVal(item, 'channel')} · ${textVal(item, 'category')}`), h('span', {}, `Queue: ${textVal(item, 'queue')}`), h('span', {}, `Assigned: ${safeName(item.assignedTo)}`), h('span', {}, `Updated ${dateTime(item.updatedAt)}`)),
    ),
    button('Open record', () => pushInteraction(item.id), 'support-button support-button-secondary'));
}
function overview() {
  const actions = [button(state.createOpen ? 'Close form' : 'New interaction', () => { state.createOpen = !state.createOpen; render(); })];
  return h('div', { class: 'support-main' },
    topHead('Support tools', 'Manage requests, coordinate appointments and referrals, and follow up with clear ownership.', actions),
    counts(),
    state.createOpen ? createForm() : null,
    queuePanel(),
    h('p', { class: 'support-footer' }, 'Synthetic mode is enforced by the service. Do not enter credentials, applicant codes, or free-text message content.'));
}
function contactCenterView() {
  let rows = state.data?.interactions || [];
  if (state.contactChannel !== 'all') {
    rows = rows.filter((item) => item.channel === state.contactChannel);
  }
  if (state.contactSearch.trim()) {
    const query = state.contactSearch.trim().toLowerCase();
    rows = rows.filter((item) => `${item.contactLabel || ''} ${item.id} ${item.channel} ${item.category} ${item.queue}`.toLowerCase().includes(query));
  }
  const channelFilter = h('select', {
    class: 'input', id: 'contact-center-channel', 'aria-label': 'Filter by contact channel',
  }, option('all', 'All channels', state.contactChannel === 'all'),
  ...(state.data?.channels || []).map((channel) => option(channel, textVal({ channel }, 'channel'), state.contactChannel === channel)));
  channelFilter.addEventListener('change', () => {
    state.contactChannel = channelFilter.value;
    render();
  });
  const search = h('input', {
    class: 'input input-wide', id: 'contact-center-search', type: 'search',
    value: state.contactSearch, placeholder: 'Search synthetic record ID or fixture',
    'aria-label': 'Search synthetic contact-center interactions',
  });
  search.addEventListener('input', () => {
    state.contactSearch = search.value;
    render();
    document.getElementById('contact-center-search')?.focus();
  });
  const stats = state.data?.contactCenterStats || {};
  const channelCounts = stats.interactionsByChannel || {};
  const channels = state.data?.channels || [];
  return h('div', { class: 'support-main' },
    topHead('Contact center', 'One agency queue for email, SMS, chat, phone, and postal mail. The records and outcomes shown here are synthetic.'),
    h('div', { class: 'support-metrics', 'aria-label': 'Synthetic contact-center summary' },
      metric('All-channel records', stats.totalInteractions ?? 0),
      metric('Awaiting a person', stats.awaitingHuman ?? 0),
      metric('Assigned staff', stats.assignedStaff ?? 0),
      metric('Practice voice calls', stats.activePracticeCalls ?? 0)),
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Synthetic records by channel'), h('p', {}, 'These counts describe the current agency’s practice records, not live contacts.'))),
      h('ul', { class: 'support-channel-summary', 'aria-label': 'Synthetic interactions by channel' },
        ...channels.map((channel) => h('li', {},
          h('span', {}, textVal({ channel }, 'channel')),
          h('strong', {}, String(channelCounts[channel] ?? 0)))))),
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' },
        h('div', {}, h('h2', {}, 'All-channel interaction queue'), h('p', {}, `Showing up to ${rows.length} recent synthetic records across the selected channel and search.`)),
        button('Refresh', loadWorkspace, 'support-button support-button-secondary')),
      h('div', { class: 'support-toolbar' },
        field('Channel', channelFilter, 'Filter the shared queue by contact method.'),
        field('Find a synthetic interaction', search, 'This does not search applicant cases or live contact details.')),
      rows.length
        ? h('div', { class: 'support-record-list' }, ...rows.map(recordRow))
        : h('div', { class: 'support-empty' },
          h('strong', {}, state.contactSearch || state.contactChannel !== 'all' ? 'No matching interactions' : 'No interactions yet'),
          h('p', {}, 'Create a synthetic interaction from Overview & queue to practice assignment and handoff across channels.'))),
    h('div', { class: 'support-panel-warning' }, 'The queue does not send messages, open a live chat, place calls, or dispatch mail. Voice controls are practice-only; call recording and transcription remain off.'));
}
function localDateTime(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function callbackPanel(item) {
  const appointment = item.appointment?.status === 'scheduled' ? item.appointment : null;
  const verified = item.category === 'general' || item.verified === true;
  const roleAllowed = item.category !== 'legal_notice' || isAdmin();
  const statusAllowed = item.status !== 'resolved' && (item.status !== 'escalated' || isAdmin());
  const assignmentAllowed = isAdmin() || String(item.assignedTo ?? '') === String(state.session?.user?.id ?? '');
  const activeCall = item.call && item.call.state !== 'practice_ended';
  const allowed = verified && roleAllowed && statusAllowed && assignmentAllowed && !activeCall;
  const blockedReason = !verified ? 'Verify this staff member’s authority before scheduling a private callback.'
    : !roleAllowed ? 'Only an administrator may schedule callbacks for legal-notice interactions.'
      : !statusAllowed ? 'Reopen this interaction or ask an administrator before scheduling.'
        : !assignmentAllowed ? 'Assign this interaction to yourself before managing its callback reminder.'
          : activeCall ? 'End the practice call before changing its callback reminder.' : null;

  if (appointment) {
    return h('section', { class: 'support-card', 'aria-labelledby': 'callback-heading' },
      h('div', { class: 'support-card-head' },
        h('div', {}, h('h2', { id: 'callback-heading' }, 'Callback reminder'), h('p', {}, 'Synthetic staff reminder only; no notification or phone call is placed.')),
        chip('Scheduled')),
      h('div', { class: 'support-facts' },
        fact('Scheduled for', dateTime(appointment.scheduledAt)),
        fact('Assigned to', safeName(appointment.assignedTo))),
      !allowed ? h('p', { class: 'support-panel-warning', style: 'margin-top:14px' }, blockedReason) : null,
      h('div', { class: 'support-actions', style: 'margin-top:14px' },
        button('Cancel reminder', () => updateCallback(item, 'cancel'), 'support-button support-button-secondary', !allowed)),
      h('p', { class: 'support-muted support-call-note' }, 'The reminder contains no callback number, notes, or case details and expires with the synthetic interaction.'));
  }

  const input = h('input', {
    class: 'input', type: 'datetime-local', id: 'callback-scheduled-at', name: 'scheduledAt',
    required: true, min: localDateTime(new Date()),
    max: localDateTime(new Date(Date.now() + 6 * 86400000)),
  });
  const form = h('form', { class: 'support-form-grid', onsubmit: async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const scheduledDate = new Date(input.value);
    if (!Number.isFinite(scheduledDate.getTime())) {
      showNotice('error', 'Choose a callback time', 'Enter a valid date and time.');
      return;
    }
    await updateCallback(item, 'schedule', scheduledDate.toISOString());
  } },
    field('Callback date and time', input, 'Must be within the next six days.'),
    h('div', { class: 'support-actions' }, h('button', { type: 'submit', class: 'support-button', disabled: !allowed || state.busy }, 'Schedule practice reminder')));
  return h('section', { class: 'support-card', 'aria-labelledby': 'callback-heading' },
    h('div', { class: 'support-card-head' },
      h('div', {}, h('h2', { id: 'callback-heading' }, 'Callback reminder'), h('p', {}, 'Schedule a synthetic staff reminder without collecting a destination.')),
      chip('Not scheduled')),
    blockedReason ? h('p', { class: 'support-panel-warning' }, blockedReason) : null,
    form,
    h('p', { class: 'support-muted support-call-note' }, 'This does not send a message, schedule an external service, or place a phone call.'));
}
async function updateCallback(item, action, scheduledAt) {
  try {
    const body = { action };
    if (scheduledAt) body.scheduledAt = scheduledAt;
    state.detail = await api(`/api/support/interactions/${encodeURIComponent(item.id)}/appointments`, { method: 'POST', body });
    await loadWorkspaceKeepDetail(item.id);
    showNotice('success', 'Callback reminder updated', 'Only a synthetic reminder was recorded; no contact was made.');
  } catch (error) {
    showNotice('error', 'Callback reminder could not be updated', error.message || 'Try again.');
  }
}
function appointmentsView() {
  const rows = (state.data?.interactions || []).filter((item) => item.channel === 'phone' && item.appointment?.status === 'scheduled')
    .sort((a, b) => a.appointment.scheduledAt.localeCompare(b.appointment.scheduledAt));
  return h('div', { class: 'support-main' },
    topHead('Appointments', 'Synthetic callback reminders tied to phone interactions; no destination or notification is stored.'),
    h('div', { class: 'support-metrics', 'aria-label': 'Callback reminder summary' },
      metric('Scheduled reminders', state.data?.contactCenterStats?.scheduledCallbacks ?? 0),
      metric('Shown here', rows.length),
      metric('Maximum horizon', '6 days'),
      metric('Notifications sent', 0)),
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' },
        h('div', {}, h('h2', {}, 'Upcoming callback reminders'), h('p', {}, 'Only the most recent 200 support interactions are loaded into this view.')),
        button('Refresh', loadWorkspace, 'support-button support-button-secondary')),
      rows.length
        ? h('div', { class: 'support-record-list' }, ...rows.map((item) => h('article', { class: 'support-record' },
          h('div', {},
            h('div', { class: 'support-record-title' }, h('span', {}, interactionTitle(item)), chip('Scheduled')),
            h('div', { class: 'support-record-meta' },
              h('span', {}, `When: ${dateTime(item.appointment.scheduledAt)}`),
              h('span', {}, `Assigned: ${safeName(item.appointment.assignedTo)}`),
              h('span', {}, `Record: ${item.id}`))),
          button('Open record', () => pushInteraction(item.id), 'support-button support-button-secondary'))))
        : h('div', { class: 'support-empty' },
          h('strong', {}, 'No callback reminders scheduled'),
          h('p', {}, 'Open an assigned synthetic phone interaction to create a staff-only practice reminder.'))),
    h('div', { class: 'support-panel-warning' }, 'Reminder records expire with their synthetic interaction after seven days. Live callback operations and caller contact details are not enabled.'));
}
function guidanceView() {
  const items = state.data?.guidance || [];
  const canManage = state.data?.canManageGuidance && isAdmin();
  const guidanceCards = items.filter((item) => item.latestApproved).map((item) => guidanceCard(item, item.latestApproved, false));
  const adminCards = canManage ? items.map((item) => guidanceCard(item, item.latestApproved, true)) : [];
  return h('div', { class: 'support-main' },
    topHead('Scripts & FAQ', 'Review generic practice examples and agency-published call guidance.',
      canManage ? [button('Add agency guidance', () => {
        state.guidanceEditor = { id: null, values: { kind: 'script', title: '', jurisdiction: '', sourceTitle: '', sourceUrl: '', reviewedOn: '', content: '', replacesGuidanceId: '' } };
        render();
      })] : []),
    h('div', { class: 'support-panel-warning' }, 'Generic examples below are not agency-approved scripts or benefit policy. Only the separately labeled approved guidance has passed an independent agency administrator review.'),
    state.guidanceEditor ? guidanceEditor(state.guidanceEditor) : null,
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' }, h('div', {},
        h('h2', {}, 'Agency-approved guidance'),
        h('p', {}, canManage ? 'Published versions are available to staff; pending, withdrawn, and prior revisions are shown to administrators only.' : 'Use only the approved version shown here. Sources and review dates are included with each item.'))),
      canManage ? (adminCards.length ? adminCards : h('div', { class: 'support-empty' },
        h('strong', {}, 'No agency guidance yet'),
        h('p', {}, 'Add a script or reference article, then have a different agency administrator review it.')))
        : (guidanceCards.length ? guidanceCards : h('div', { class: 'support-empty' },
          h('strong', {}, 'No approved agency guidance yet'),
          h('p', {}, 'Ask an agency administrator to publish reviewed call guidance.')))),
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Practice scripts'), h('p', {}, 'General examples only; they do not replace local procedures.'))),
      ...CALL_SCRIPTS.map((script) => h('details', { class: 'support-reference' },
        h('summary', {}, script.title),
        h('ol', {}, ...script.steps.map((step) => h('li', {}, step)))))),
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Frequently asked questions'), h('p', {}, 'Answers describe these demonstration tools, not program eligibility.'))),
      ...SUPPORT_FAQ.map((entry) => h('details', { class: 'support-reference' },
        h('summary', {}, entry.question), h('p', {}, entry.answer)))),
    h('section', { class: 'support-card' },
      h('h2', {}, 'Knowledge base'),
      h('p', { class: 'support-muted', style: 'margin-top:8px' }, 'Generic FAQs describe these demonstration tools only. Do not use them to answer program eligibility or legal-rights questions.')));
}
function guidanceEditor(edit) {
  const values = edit.values || {};
  const title = h('input', { id: 'guidance-title', name: 'title', class: 'input', type: 'text', required: true, maxLength: 160, value: values.title || '' });
  const kind = h('select', { id: 'guidance-kind', name: 'kind', class: 'input', required: true },
    option('script', 'Call script', values.kind === 'script'),
    option('reference_article', 'Reference article', values.kind === 'reference_article'));
  const jurisdiction = h('input', { id: 'guidance-jurisdiction', name: 'jurisdiction', class: 'input', type: 'text', required: true, maxLength: 120, value: values.jurisdiction || '' });
  const sourceTitle = h('input', { id: 'guidance-source-title', name: 'sourceTitle', class: 'input', type: 'text', required: true, maxLength: 200, value: values.sourceTitle || '' });
  const sourceUrl = h('input', { id: 'guidance-source-url', name: 'sourceUrl', class: 'input', type: 'url', required: true, maxLength: 500, value: values.sourceUrl || '' });
  const reviewedOn = h('input', { id: 'guidance-reviewed-on', name: 'reviewedOn', class: 'input', type: 'date', required: true, value: values.reviewedOn || '' });
  const content = h('textarea', { id: 'guidance-content', name: 'content', class: 'input support-guidance-content', required: true, maxLength: 12000, rows: 8 }, values.content || '');
  const replacement = !edit.id ? h('div', { class: 'field support-span-all' },
    h('label', { for: 'guidance-replaces' }, 'Withdrawn guidance this replaces (optional)'),
    h('select', { id: 'guidance-replaces', name: 'replacesGuidanceId', class: 'input' },
      option('', 'No predecessor selected', !values.replacesGuidanceId),
      ...(state.data?.guidance || []).filter((item) => item.withdrawal).map((item) => {
        const priorVersion = item.latestApproved || item.revisions?.[0];
        return option(item.id, `${priorVersion?.title || 'Untitled guidance'} · withdrawn ${dateTime(item.withdrawal.withdrawnAt)}`,
          values.replacesGuidanceId === item.id);
      })),
    h('span', { class: 'hint' }, 'The new guidance remains pending until a different administrator approves it.')) : null;
  return h('form', { class: 'support-card', onsubmit: async (event) => {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    state.guidanceEditor.values = payload;
    setBusy(true);
    try {
      const path = edit.id
        ? `/api/support/guidance/${encodeURIComponent(edit.id)}/revisions`
        : '/api/support/guidance';
      await api(path, { method: 'POST', body: payload });
      state.guidanceEditor = null;
      state.data = await loadSupportData();
      showNotice('success', 'Guidance submitted', 'A different agency administrator must review it before staff can use it as approved guidance.');
    } catch (error) {
      showNotice('error', 'Guidance was not submitted', error.message || 'Check the fields and try again.');
    } finally {
      setBusy(false);
    }
  } },
  h('div', { class: 'support-card-head' }, h('div', {},
    h('h2', {}, edit.id ? 'Create a new revision' : 'Add agency guidance'),
    h('p', {}, 'Provide a jurisdiction, source, and source review date. Do not include contact details, transcripts, or case narratives.'))),
  h('div', { class: 'support-form-grid' },
    replacement,
    field('Content type', kind), field('Title', title), field('Jurisdiction', jurisdiction),
    field('Source title', sourceTitle), field('HTTPS source URL', sourceUrl), field('Source reviewed on', reviewedOn),
    h('div', { class: 'field support-span-all' }, h('label', { for: content.id }, 'Guidance text'), content,
      h('span', { class: 'hint' }, 'Use general, reusable call instructions. Contact details, personal identifiers, case narratives, and transcripts are rejected.'))),
  h('div', { class: 'support-actions' },
    h('button', { type: 'submit', class: 'support-button', disabled: state.busy }, 'Submit for independent review'),
    button('Cancel', () => { state.guidanceEditor = null; render(); }, 'support-button support-button-secondary')));
}
function guidanceAnchorId(id) {
  return `support-guidance-${String(id).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}
function guidanceStatusLabel(status) {
  return ({
    approved: 'Approved',
    pending_review: 'Pending review',
    withdrawn: 'Withdrawn',
    not_approved: 'Not approved',
  })[status] || 'Status unavailable';
}
function guidanceCard(item, revision, adminView) {
  const pending = item.pendingRevision;
  const editSource = revision || item.revisions?.[0];
  const renderRevision = (version, status, actions = []) => h('article', { class: 'support-guidance-item' },
    h('div', { class: 'support-card-head' },
      h('div', {}, h('span', { class: 'support-eyebrow' }, version.kind === 'reference_article' ? 'Reference article' : 'Call script'),
        h('h3', {}, version.title), h('p', {}, version.jurisdiction)),
      h('div', { class: 'support-actions' },
        chip(status === 'approved' ? 'Approved' : status === 'withdrawn' ? 'Withdrawn' : 'Pending review',
          status === 'approved' ? 'support-chip-good' : 'support-chip-warn'),
        status === 'approved' && version.reviewOverdue ? chip('Review overdue', 'support-chip-warn') : null)),
    h('p', { class: 'support-guidance-copy' }, version.content),
    h('div', { class: 'support-guidance-source' },
      h('span', {}, `Source: ${version.sourceTitle}`),
      h('a', { href: version.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open source'),
      h('span', {}, `Source reviewed: ${version.reviewedOn}`),
      status === 'approved' && version.reviewDueOn ? h('span', {}, `Review due: ${version.reviewDueOn}`) : null,
      version.approvedAt ? h('span', {}, `Approved: ${dateTime(version.approvedAt)} by ${version.reviewer}`) : null),
    status === 'approved' && version.reviewOverdue
      ? h('div', { class: 'support-panel-warning', role: 'status' }, `This approved guidance is overdue for review (due ${version.reviewDueOn}). Confirm the source and submit a new revision for independent approval.`)
      : null,
    actions.length ? h('div', { class: 'support-actions' }, ...actions) : null);
  const cards = [];
  if (adminView && pending) {
    const reviewActions = pending.canReview && !item.withdrawal ? [
      button('Approve revision', () => reviewGuidance(item.id, pending.id, 'approve'), 'support-button'),
      button('Reject revision', () => reviewGuidance(item.id, pending.id, 'reject'), 'support-button support-button-secondary'),
    ] : [];
    cards.push(renderRevision(pending, 'pending_review', reviewActions));
    if (item.withdrawal) cards.push(h('div', { class: 'support-panel-warning' }, 'This guidance was withdrawn and can no longer be reviewed or published.'));
    else if (!pending.canReview) cards.push(h('div', { class: 'support-panel-warning' }, 'You submitted this revision. A different active agency administrator must review it.'));
  }
  if (revision) {
    const actions = [];
    if (adminView && !pending && !item.withdrawal) {
      actions.push(button('Create new revision', () => {
      state.guidanceEditor = { id: item.id, values: {
        kind: revision.kind, title: revision.title, jurisdiction: revision.jurisdiction,
        sourceTitle: revision.sourceTitle, sourceUrl: revision.sourceUrl,
        reviewedOn: revision.reviewedOn, content: revision.content,
      } };
      render();
      }, 'support-button support-button-secondary'));
    }
    if (adminView && !item.withdrawal) {
      actions.push(button('Withdraw from staff', () => withdrawGuidance(item.id), 'support-button support-button-secondary'));
    }
    if (adminView && item.withdrawal) {
      actions.push(button('Create replacement', () => {
        state.guidanceEditor = { id: null, values: {
          kind: revision.kind, title: '', jurisdiction: revision.jurisdiction,
          sourceTitle: '', sourceUrl: '', reviewedOn: '', content: '',
          replacesGuidanceId: item.id,
        } };
        render();
      }, 'support-button support-button-secondary'));
    }
    cards.push(renderRevision(revision, item.withdrawal ? 'withdrawn' : 'approved', actions));
    if (item.withdrawal) cards.push(h('div', { class: 'support-panel-warning' },
      `Withdrawn ${dateTime(item.withdrawal.withdrawnAt)} by ${item.withdrawal.withdrawnBy}. Revision history remains available to administrators.`));
  } else if (adminView && editSource && !pending && !item.withdrawal) {
    cards.push(h('div', { class: 'support-actions' }, button('Create new revision', () => {
      state.guidanceEditor = { id: item.id, values: {
        kind: editSource.kind, title: editSource.title, jurisdiction: editSource.jurisdiction,
        sourceTitle: editSource.sourceTitle, sourceUrl: editSource.sourceUrl,
        reviewedOn: editSource.reviewedOn, content: editSource.content,
      } };
      render();
    }, 'support-button support-button-secondary')));
  }
  if (adminView && item.replacesGuidance) {
    cards.push(h('div', { class: 'support-panel-warning support-guidance-related' },
      'Replaces withdrawn guidance: ',
      h('a', { href: `#${guidanceAnchorId(item.replacesGuidance.id)}` }, item.replacesGuidance.title),
      '. This item has its own review and approval history.'));
  }
  if (adminView && item.replacedBy?.length) {
    cards.push(h('div', { class: 'support-panel-warning support-guidance-related' },
      ...item.replacedBy.map((successor) => h('p', {},
        `Replacement · ${guidanceStatusLabel(successor.status)}: `,
        h('a', { href: `#${guidanceAnchorId(successor.id)}` }, successor.title)))));
  }
  const revisions = adminView ? h('details', { class: 'support-reference' },
    h('summary', {}, `Revision history (${item.revisions.length})`),
    h('ol', { class: 'support-guidance-history' }, ...item.revisions.map((entry) => h('li', {},
      h('strong', {}, `Revision ${entry.revision} · ${entry.status.replace('_', ' ')}`),
      entry.status === 'approved' && entry.reviewOverdue
        ? h('p', { class: 'support-panel-warning' }, `Review overdue · due ${entry.reviewDueOn}`)
        : null,
      h('p', {}, `${entry.title} · ${entry.jurisdiction}`),
      h('p', {}, entry.content),
      h('small', {}, `Submitted by ${entry.createdBy} · ${dateTime(entry.createdAt)}${entry.reviewer ? ` · reviewed by ${entry.reviewer} ${dateTime(entry.approvedAt)}` : ''}`))))) : null;
  return h('div', {
    class: 'support-guidance-entry',
    ...(adminView ? { id: guidanceAnchorId(item.id), tabindex: '-1' } : {}),
  }, ...cards, revisions);
}
async function reviewGuidance(id, revisionId, decision) {
  setBusy(true);
  try {
    await api(`/api/support/guidance/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}/review`, {
      method: 'POST', body: { decision },
    });
    state.data = await loadSupportData();
    showNotice('success', decision === 'approve' ? 'Revision approved' : 'Revision rejected',
      decision === 'approve' ? 'The approved version is now available to agency staff.' : 'This revision will not be shown to staff as approved.');
  } catch (error) {
    showNotice('error', 'Review was not saved', error.message || 'Try again.');
  } finally {
    setBusy(false);
  }
}
async function withdrawGuidance(id) {
  if (!window.confirm('Withdraw this guidance from staff now? Administrators will retain its revision history.')) return;
  setBusy(true);
  try {
    await api(`/api/support/guidance/${encodeURIComponent(id)}/withdraw`, { method: 'POST', body: {} });
    state.data = await loadSupportData();
    showNotice('success', 'Guidance withdrawn', 'Staff can no longer receive this item as approved guidance. Administrators can still review its history.');
  } catch (error) {
    showNotice('error', 'Guidance was not withdrawn', error.message || 'Try again.');
  } finally {
    setBusy(false);
  }
}
function complianceView() {
  const comms = state.data?.communications || {};
  const providers = comms.providers || {};
  const channelCapabilities = comms.channelCapabilities || {};
  const statusText = (value) => ({
    connected: 'API access verified',
    configured_unverified: 'Key configured; API not verified',
    not_configured: 'Not configured',
    not_connected: 'Not connected',
    not_applicable: 'Not applicable',
    unavailable: 'Status unavailable',
  })[value] || 'Status unavailable';
  const capabilityText = (value) => ({
    synthetic_only: 'Synthetic queue only',
    inbound_sms_adapter: 'Inbound SMS (agency-gated)',
    practice_only: 'Practice controls only',
    not_implemented: 'Not implemented here',
    staff_workspace_only: 'Staff tools only',
  })[value] || 'Unavailable';
  const channels = [
    { key: 'email', label: 'Email' },
    { key: 'sms', label: 'SMS/text' },
    { key: 'chat', label: 'Web/app chat' },
    { key: 'phone', label: 'Voice/phone' },
    { key: 'mail', label: 'Postal mail' },
    { key: 'push', label: 'Push notifications' },
    { key: 'inApp', label: 'In-app messaging' },
  ];
  const providerFor = (channel) => {
    const capability = channelCapabilities[channel.key] || {};
    return capability.providerKey
      ? providers[capability.providerKey]
      : { name: capability.providerName, status: capability.providerStatus };
  };
  const providerRow = (channel) => {
    const capability = channelCapabilities[channel.key] || {};
    const provider = providerFor(channel) || {};
    const scope = provider.scope === 'staff_invitations_only' ? ' · staff invitations only'
      : provider.scope === 'account_access_only' ? ' · account access only; no live delivery' : '';
    const approvals = (state.data?.liveContactApprovals || []).filter((item) => item.channel === channel.key);
    const fullyApprovedPurposes = approvals.filter((item) => Object.values(item.approvals)
      .every((approval) => approval.status === 'approved')).length;
    const approvalStatus = `${fullyApprovedPurposes} of ${approvals.length} purposes fully approved; see agency register`;
    const liveEnabled = false;
    return h('tr', {},
      h('th', { scope: 'row' }, channel.label),
      h('td', {}, capabilityText(capability.capability)),
      h('td', {}, `${provider.name || 'No provider selected'}: ${statusText(provider.status)}${scope}`),
      h('td', {}, approvalStatus),
      h('td', {}, liveEnabled ? 'Authorized' : 'Not authorized'));
  };
  const channelStatusCard = h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' },
      h('div', {},
        h('h2', {}, 'Channel capability and provider status'),
        h('p', {}, 'Provider connection, app capability, agency approvals, and live authorization are separate.'))),
    h('div', { class: 'support-table-wrap' },
      h('table', { class: 'support-status-table' },
        h('thead', {},
          h('tr', {},
            h('th', { scope: 'col' }, 'Channel'),
            h('th', { scope: 'col' }, 'App capability'),
            h('th', { scope: 'col' }, 'Provider connection'),
            h('th', { scope: 'col' }, 'Agency approvals'),
            h('th', { scope: 'col' }, 'Live use'))),
        h('tbody', {}, ...channels.map(providerRow)))),
    h('ul', { class: 'support-gate-list' },
      ...channels
        .filter((channel) => channelCapabilities[channel.key]?.detail)
        .map((channel) => h('li', {}, `${channel.label}: ${channelCapabilities[channel.key].detail}`))),
    h('p', { class: 'support-muted', style: 'margin-top:12px' },
      `Contact-center source: ${comms.contactCenter?.source || 'not configured'}; mode: ${comms.contactCenter?.mode || 'unavailable'}.`));
  const deliveryGateCard = h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' },
      h('div', {},
        h('h2', {}, 'Live delivery gates'),
        h('p', {}, 'All external contact remains disabled until every applicable approval is recorded.'))),
    h('ul', { class: 'support-gate-list' },
      ...(comms.liveDeliveryBlockedBy || []).map((item) => h('li', {}, item))),
    h('p', { class: 'support-muted' },
      `Live delivery enabled: ${comms.liveDeliveryEnabled === true ? 'Yes' : 'No'}. Live calling enabled: ${comms.contactCenter?.liveCallsEnabled === true ? 'Yes' : 'No'}.`));
  const recordingCard = h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' },
      h('div', {},
        h('h2', {}, 'Recording and data boundaries'),
        h('p', {}, 'The current implementation is practice-only.'))),
    h('ul', { class: 'support-gate-list' },
      h('li', {}, `Call recording enabled: ${comms.callRecordingEnabled === true ? 'Yes' : 'No'}.`),
      h('li', {}, `Call transcription enabled: ${comms.callTranscriptionEnabled === true ? 'Yes' : 'No'}.`),
      h('li', {}, 'No live phone destinations, call audio, or transcripts are collected.'),
      h('li', {}, 'Appointments are synthetic staff reminders and expire with their interaction.'),
      h('li', {}, 'Agency consent, retention, sender/caller identity, and operations review remain separate release gates.')),
    h('div', { class: 'support-card-head', style: 'margin-top:18px' },
      h('div', {},
        h('h3', {}, 'Voice authorization gates'),
        h('p', {}, 'Voice operations are blocked independently from other channels.'))),
    h('ul', { class: 'support-gate-list' },
      ...(comms.liveCallingBlockedBy || []).map((item) => h('li', {}, item))));

  return h('div', { class: 'support-main' },
    topHead('Compliance & safety', 'Current connection state and controls for the demonstration tools.'),
    liveContactApprovalRegister(),
    channelStatusCard,
    deliveryGateCard,
    recordingCard);
}
function liveContactApprovalRegister() {
  const records = state.data?.liveContactApprovals || [];
  const columns = [
    { id: 'email', label: 'Email' },
    { id: 'sms', label: 'SMS/text' },
    { id: 'chat', label: 'Web/app chat' },
    { id: 'phone', label: 'Voice/phone' },
    { id: 'mail', label: 'Postal mail' },
    { id: 'push', label: 'Push notifications' },
    { id: 'inApp', label: 'Applicant in-app inbox' },
  ];
  const purposes = [
    { id: 'general_support', label: 'General support' },
    { id: 'private_case_support', label: 'Private case support' },
    { id: 'legal_notice', label: 'Legal notice' },
  ];
  const gates = [
    { id: 'consent', label: 'Consent' },
    { id: 'retention', label: 'Retention' },
    { id: 'identity', label: 'Sender/caller identity' },
    { id: 'operations', label: 'Operations' },
  ];
  const rows = records.map((record) => h('tr', {},
    h('th', { scope: 'row' }, record.channelLabel),
    h('td', {}, record.purposeLabel),
    ...gates.map(({ id, label }) => {
      const approval = record.approvals[id];
      const status = approval.status === 'approved' ? 'Approved' : 'Disabled';
      const gateLabel = id === 'identity' && record.identityType === 'caller' ? 'Caller identity' : label;
      const reviewer = safeName(approval.updatedBy);
      const details = approval.updatedAt
        ? ` · ${reviewer} · ${dateTime(approval.updatedAt)}${approval.policyVersion ? ` · policy ${approval.policyVersion}` : ''}${approval.evidenceReference ? ` · evidence ${approval.evidenceReference}` : ''}`
        : '';
      return h('td', {}, h('span', {
        title: `${gateLabel}: ${status}${details}`,
        class: approval.status === 'approved' ? 'support-chip support-chip-approved' : 'support-chip',
      }, `${gateLabel}: ${status}`));
    })));
  const history = state.data?.liveContactApprovalHistory || [];
  const historyView = isAdmin()
    ? h('details', { class: 'support-approval-history' },
      h('summary', {}, `Approval change history (${history.length})`),
      history.length ? h('div', { class: 'support-table-wrap' },
        h('table', { class: 'support-status-table' },
          h('thead', {}, h('tr', {},
            ...['Channel', 'Purpose', 'Approval area', 'Status', 'Changed by', 'Changed at', 'Policy version', 'Evidence reference']
              .map((label) => h('th', { scope: 'col' }, label)))),
          h('tbody', {}, ...history.map((entry) => h('tr', {},
            h('th', { scope: 'row' },
              h('span', { class: 'support-approval-history-label' }, 'Channel'),
              entry.channelLabel),
            h('td', {},
              h('span', { class: 'support-approval-history-label' }, 'Purpose'),
              entry.purposeLabel),
            h('td', {},
              h('span', { class: 'support-approval-history-label' }, 'Approval area'),
              entry.gateLabel),
            h('td', {},
              h('span', { class: 'support-approval-history-label' }, 'Status'),
              entry.status === 'approved' ? 'Approved' : 'Disabled'),
            h('td', {},
              h('span', { class: 'support-approval-history-label' }, 'Changed by'),
              entry.actor),
            h('td', {},
              h('span', { class: 'support-approval-history-label' }, 'Changed at'),
              h('time', { datetime: entry.at || '' }, dateTime(entry.at))),
            h('td', {},
              h('span', { class: 'support-approval-history-label' }, 'Policy version'),
              entry.policyVersion || '—'),
            h('td', {},
              h('span', { class: 'support-approval-history-label' }, 'Evidence reference'),
              entry.evidenceReference || '—')))))
      ) : h('p', { class: 'support-muted' }, 'No approval changes have been recorded yet.'))
    : null;
  const form = isAdmin() ? (() => {
    const channel = h('select', { class: 'input', id: 'approval-channel', required: true },
      ...columns.map((item) => option(item.id, item.label, item.id === 'email')));
    const purpose = h('select', { class: 'input', id: 'approval-purpose', required: true },
      ...purposes.map((item) => option(item.id, item.label, item.id === 'general_support')));
    const gate = h('select', { class: 'input', id: 'approval-gate', required: true },
      ...gates.map((item) => option(item.id, item.label, item.id === 'consent')));
    const status = h('select', { class: 'input', id: 'approval-status', required: true },
      option('disabled', 'Disabled', true), option('approved', 'Approved'));
    const policyVersion = h('input', {
      class: 'input', id: 'approval-policy-version', maxLength: 120,
      placeholder: 'Policy version ID, such as policy-2026-v1', autocomplete: 'off',
    });
    const evidenceReference = h('input', {
      class: 'input', id: 'approval-evidence-reference', maxLength: 120,
      placeholder: 'Opaque agency approval record ID', autocomplete: 'off',
    });
    const updateRequirements = () => {
      const required = status.value === 'approved';
      policyVersion.required = required;
      evidenceReference.required = required;
    };
    status.addEventListener('change', updateRequirements);
    return h('form', { class: 'support-form-grid', onsubmit: async (event) => {
      event.preventDefault();
      updateRequirements();
      if (!event.currentTarget.reportValidity()) return;
      await updateLiveContactApproval({
        channel: channel.value,
        purpose: purpose.value,
        gate: gate.value,
        status: status.value,
        policyVersion: policyVersion.value,
        evidenceReference: evidenceReference.value,
      });
    } },
    field('Channel', channel),
    field('Purpose', purpose),
    field('Approval area', gate),
    field('Status', status),
    field('Policy version', policyVersion, 'Required when approving a gate.'),
    field('Evidence reference', evidenceReference, 'Use an agency record reference, not personal data.'),
    h('div', { class: 'support-actions' },
      h('button', { type: 'submit', class: 'support-button', disabled: state.busy }, 'Save agency approval status')));
  })() : h('p', { class: 'support-muted' }, 'Staff can review these records; only an agency administrator can update them.');
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' },
      h('div', {},
        h('h2', {}, 'This agency’s live-contact approval register'),
        h('p', {}, 'Each channel and purpose has separate consent, retention, sender/caller identity, and operations records.'))),
    h('div', { class: 'support-table-wrap' },
      h('table', { class: 'support-status-table' },
        h('thead', {}, h('tr', {},
          h('th', { scope: 'col' }, 'Channel'),
          h('th', { scope: 'col' }, 'Purpose'),
          ...gates.map((item) => h('th', { scope: 'col' }, item.label)))),
        h('tbody', {}, ...rows))),
    form,
    historyView,
    h('p', { class: 'support-panel-warning' },
      'These agency records do not turn on live messaging or calling. Provider selection, connection checks, and live delivery remain separate.'));
}
async function updateLiveContactApproval(input) {
  setBusy(true);
  try {
    await api('/api/support/live-contact-approvals', { method: 'PUT', body: input });
    state.data = await loadSupportData();
    showNotice('success', 'Agency approval status saved', 'The record is stored for this agency only. Live contact remains disabled.');
  } catch (error) {
    showNotice('error', 'Agency approval status was not saved', error.message || 'Check the fields and try again.');
  } finally {
    setBusy(false);
  }
}
function performanceView() {
  const stats = state.data?.contactCenterStats || {};
  const recent = state.data?.interactions || [];
  const statuses = ['open', 'awaiting_human', 'escalated', 'resolved'];
  return h('div', { class: 'support-main' },
    topHead('Performance', 'Counts from synthetic all-channel support records only; these are not live service-level metrics or staff ratings.'),
    h('div', { class: 'support-metrics', 'aria-label': 'Synthetic contact-center metrics' },
      metric('All-channel records', stats.totalInteractions ?? 0),
      metric('Voice practice calls', stats.activePracticeCalls ?? 0),
      metric('Awaiting a person', stats.awaitingHuman ?? 0),
      metric('Scheduled reminders', stats.scheduledCallbacks ?? 0)),
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Recent all-channel records by status'), h('p', {}, `Counts below use the ${recent.length} most recently updated records in the current view.`))),
      h('div', { class: 'support-facts' },
        ...statuses.map((status) => fact(textVal({ status }, 'status'), recent.filter((item) => item.status === status).length)),
        fact('Staff with assigned work', stats.assignedStaff ?? 0))),
    h('div', { class: 'support-panel-warning' }, 'Do not use synthetic metrics to assess staff performance, public service levels, or agency compliance.'));
}
function detailView(item) {
  if (!item) return h('section', { class: 'support-card support-loading', role: 'status' }, h('span', { class: 'support-skeleton support-skeleton-title' }), h('span', { class: 'support-skeleton' }), h('span', { class: 'visually-hidden' }, 'Loading interaction detail'));
  const sensitive = item.category === 'private_case' || item.category === 'legal_notice';
  const adminLegal = item.category === 'legal_notice';
  const verify = sensitive ? verificationPanel(item, adminLegal) : null;
  return h('div', { class: 'support-main' },
    h('div', { class: 'support-detail-head' }, h('div', {}, h('span', { class: 'support-eyebrow' }, `Interaction / ${textVal(item, 'queue')}`), h('h1', {}, interactionTitle(item)), h('p', { class: 'support-muted' }, `Record ${item.id}`)),
      button('Back to queue', () => pushInteraction(null), 'support-button support-button-secondary')),
    h('section', { class: 'support-card' },
      h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Interaction overview'), h('p', {}, item.source === 'provider_inbound'
        ? 'Provider-verified inbound metadata. Message text is retained only under an approved agency policy; phone numbers are never stored.'
        : 'All contact information shown here is synthetic.'))),
      h('div', { class: 'support-facts' },
        fact('Status', textVal(item, 'status')), fact('Channel', textVal(item, 'channel')), fact('Category', textVal(item, 'category')),
        fact('Queue', textVal(item, 'queue')), fact('Assigned to', safeName(item.assignedTo)), fact('Language', textVal(item, 'language')),
        fact('Accessibility', textVal(item, 'accessibility')), fact('Created', dateTime(item.createdAt)), fact('Updated', dateTime(item.updatedAt))),
      h('div', { class: 'support-panel-warning', style: 'margin-top:14px' }, 'Simulation only. These tools do not send messages or place calls. Calls are not recorded. No legal notice is actually delivered.')),
    verify,
    item.source === 'provider_inbound' ? inboundReplyPanel(item) : null,
    item.channel === 'phone' ? phoneCallPanel(item) : null,
    item.channel === 'phone' ? callbackPanel(item) : null,
    messagePanel(item),
    assignmentPanel(item),
    preferencesPanel(item),
    workflowPanel(item),
    historyPanel(item));
}
function inboundReplyPanel(item) {
  const visible = item.canReviewInboundReply === true && state.replyContent?.interactionId === item.id;
  const content = visible ? h('div', { class: 'support-panel-warning' },
    h('strong', {}, 'Retained inbound reply'),
    h('p', { class: 'support-reply-content' }, state.replyContent.text),
    h('p', { class: 'support-muted' }, `Automatically removed ${dateTime(state.replyContent.expiresAt)}.`),
    button('Hide reply', () => hideReplyContent(), 'support-button support-button-secondary')) : null;
  const reviewButton = item.canReviewInboundReply
    ? button(visible ? 'Refresh reply' : 'Review retained reply', async () => {
      try {
        const reply = await api(`/api/support/interactions/${encodeURIComponent(item.id)}/reply`);
        state.replyContent = { interactionId: item.id, ...reply };
        scheduleReplyContentExpiry(state.replyContent);
        render();
      } catch (error) { showNotice('error', 'Reply is unavailable', error.message || 'The retained reply could not be loaded.'); }
    }, 'support-button support-button-secondary')
    : null;
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' }, h('div', {},
      h('h2', {}, 'Inbound reply'),
      h('p', {}, item.canReviewInboundReply
        ? 'Agency-approved staff may view this encrypted reply until its approved expiry.'
        : 'No reply content is available to your role under the current agency-approved policy.'))),
    content,
    reviewButton,
    h('p', { class: 'support-muted' }, 'Inbound review does not send a reply, start a call, or enable outbound messaging.'));
}
function hideReplyContent() {
  clearTimeout(state.replyExpiryTimer);
  state.replyExpiryTimer = null;
  state.replyContent = null;
  render();
}
function scheduleReplyContentExpiry(reply) {
  clearTimeout(state.replyExpiryTimer);
  const checkExpiry = () => {
    const remaining = Date.parse(reply.expiresAt) - Date.now();
    if (remaining <= 0) {
      if (state.replyContent?.interactionId === reply.interactionId) {
        state.replyContent = null;
        render();
      }
      state.replyExpiryTimer = null;
      return;
    }
    state.replyExpiryTimer = setTimeout(checkExpiry, Math.min(remaining, 60000));
  };
  checkExpiry();
}
function fact(label, value) { return h('div', { class: 'support-fact' }, h('span', {}, label), h('strong', {}, value || '—')); }
function verificationPanel(item, adminLegal) {
  const active = item.verified === true;
  const expires = item.verificationExpiresAt ? dateTime(item.verificationExpiresAt) : null;
  const identity = h('input', { type: 'checkbox', id: 'verify-identity', required: true });
  const authority = h('input', { type: 'checkbox', id: 'verify-authority', required: true });
  const verifyButton = h('button', { type: 'submit', class: 'support-button', disabled: active || state.busy || (adminLegal && !isAdmin()) }, active ? 'Verified for this staff session' : 'Attest verification');
  const form = h('form', { onsubmit: async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    verifyButton.disabled = true;
    try {
      const updated = await api(`/api/support/interactions/${encodeURIComponent(item.id)}/verify`, { method: 'POST', body: { identityVerified: true, authorityVerified: true } });
      state.detail = updated; showNotice('success', 'Verification recorded', 'Attestation applies to this staff member for up to 10 minutes.'); render();
    } catch (error) { showNotice('error', 'Verification could not be recorded', error.message || 'Try again.'); verifyButton.disabled = false; }
  } },
    h('label', { class: 'check', for: 'verify-identity' }, identity, h('span', {}, 'I verified the synthetic identity.')),
    h('label', { class: 'check', for: 'verify-authority' }, authority, h('span', {}, 'I verified the case authorization.')),
    verifyButton);
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Staff verification'), h('p', {}, 'Private case details and messages require staff-specific verification.'))),
    adminLegal && !isAdmin() ? h('div', { class: 'support-panel-warning' }, 'Legal notice verification requires an administrator.') : null,
    active ? h('p', { class: 'support-panel-warning' }, `Verification is active${expires ? ` until ${expires}` : ''}. Use it only for this staff member and this synthetic interaction.`) :
      h('div', {}, h('p', { class: 'support-muted' }, 'This attestation confirms synthetic identity and case authorization. It expires after 10 minutes.'), form));
}
function messagePanel(item) {
  const sensitive = item.category !== 'general';
  const verified = item.verified === true;
  const locked = item.contentLocked === true;
  const templateOptions = (state.data?.templates || []).filter((t) => ['hours', 'documents', 'callback', 'notice'].includes(t.id));
  const template = h('select', { class: 'input', id: 'message-template', name: 'templateId', required: true },
    option('', 'Choose approved template'), ...templateOptions.map((item) => option(item.id, item.label)));
  const direction = h('select', { class: 'input', id: 'message-direction', name: 'direction', required: true }, option('outbound', 'Outbound simulation'), option('inbound', 'Inbound simulation'));
  const outcome = h('select', { class: 'input', id: 'message-outcome', name: 'outcome', required: true },
    option('simulated_delivered', 'Simulated delivered'), option('failed', 'Failed'), option('unknown', 'Unknown'));
  const noticeApproved = h('input', { type: 'checkbox', id: 'notice-approved', name: 'noticeApproved', required: item.category === 'legal_notice' });
  const approvalRow = h('label', { class: 'check', for: 'notice-approved' }, noticeApproved, h('span', {}, 'I approve recording a legal-notice template simulation (not actual delivery).'));
  function updateDirection() {
    const inbound = direction.value === 'inbound';
    outcome.replaceChildren(...(inbound ? [option('simulated_received', 'Simulated received')] : [
      option('simulated_delivered', 'Simulated delivered'), option('failed', 'Failed'), option('unknown', 'Unknown'),
    ]));
    outcome.value = inbound ? 'simulated_received' : 'simulated_delivered';
    approvalRow.hidden = !(item.category === 'legal_notice' && !inbound);
    noticeApproved.required = item.category === 'legal_notice' && !inbound;
  }
  direction.addEventListener('change', updateDirection);
  updateDirection();
  const form = h('form', { class: 'support-form-grid', onsubmit: async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const isOutbound = direction.value === 'outbound';
    const body = { templateId: template.value, direction: direction.value, outcome: outcome.value };
    if (item.category === 'legal_notice' && isOutbound) body.noticeApproved = noticeApproved.checked;
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      state.detail = await api(`/api/support/interactions/${encodeURIComponent(item.id)}/messages`, { method: 'POST', body });
      showNotice('success', 'Simulation outcome recorded', `Outcome: ${textVal({ outcome: outcome.value }, 'outcome')}. No message body was sent.`);
      render();
    } catch (error) { showNotice('error', 'Could not record simulation', error.message || 'Try again.'); submit.disabled = false; }
  } },
    field('Approved template', template, 'Only named templates are available; no message body is entered.'),
    field('Direction', direction),
    field('Outcome', outcome),
    h('div', { class: 'field support-span-all' }, approvalRow),
    h('div', { class: 'support-actions support-span-all' }, h('button', { type: 'submit', class: 'support-button', disabled: state.busy || (sensitive && !verified) || locked || (item.category === 'legal_notice' && !isAdmin()) }, 'Record simulated outcome')));
  const disabledReason = locked ? 'Interaction content is locked; no template details are available.' :
    sensitive && !verified ? 'Complete staff verification before recording a private or legal interaction.' :
      item.category === 'legal_notice' && !isAdmin() ? 'Legal notice simulations are administrator-only.' : null;
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Template interaction'), h('p', {}, 'Choose an approved template and record only a truthful simulation outcome.'))),
    disabledReason ? h('p', { class: 'support-panel-warning' }, disabledReason) : null,
    item.category === 'legal_notice' ? h('p', { class: 'support-panel-warning' },
      'This simulated support interaction is not a case notice. For a program-case notice draft and independent staff review, use ',
      h('a', { href: '/program-cases.html' }, 'Program cases'), '. No notice is delivered there either.') : null,
    h('p', { class: 'support-muted' }, 'Never enter real contact information, credentials, codes, or message text.'),
    form);
}
function phoneCallPanel(item) {
  const call = item.call;
  const active = call && call.state !== 'practice_ended';
  const locked = item.category !== 'general' && item.verified !== true;
  const restricted = (item.category === 'legal_notice' && !isAdmin()) || item.status === 'resolved'
    || (item.status === 'escalated' && !isAdmin());
  const currentAssignee = call?.assignedTo ?? item.assignedTo;
  const assignmentBlocked = !isAdmin() && String(currentAssignee ?? '') !== String(state.session?.user?.id ?? '');
  const unavailable = locked || restricted || assignmentBlocked;
  const stateText = call ? labels.callState[call.state] || 'Practice call status unavailable' : 'No practice call started';
  const staff = state.data?.staff || [];
  const recipient = h('select', { class: 'input', id: 'practice-call-transfer-to', name: 'assignedTo' },
    option('', 'Choose staff member'), ...staff.map((person) => option(String(person.id), person.displayName)));
  const actions = [];
  if (!active) actions.push(button('Start practice call', () => practiceCallAction(item, 'start'), 'support-button', unavailable));
  if (call?.state === 'practice_connected') {
    actions.push(button('Put on hold', () => practiceCallAction(item, 'hold'), 'support-button support-button-secondary', unavailable));
    actions.push(button('End practice call', () => practiceCallAction(item, 'end'), 'support-button support-button-secondary', unavailable));
    actions.push(button('Warm transfer', () => {
      if (!recipient.value) { recipient.setCustomValidity('Choose an active staff member.'); recipient.reportValidity(); recipient.setCustomValidity(''); return; }
      practiceCallAction(item, 'warm_transfer', Number(recipient.value));
    }, 'support-button support-button-secondary', unavailable));
  } else if (call?.state === 'practice_held') {
    actions.push(button('Resume call', () => practiceCallAction(item, 'resume'), 'support-button support-button-secondary', unavailable));
    actions.push(button('End practice call', () => practiceCallAction(item, 'end'), 'support-button support-button-secondary', unavailable));
  }
  const reason = locked ? 'Staff verification is required before using controls for this private interaction.'
    : restricted ? 'This interaction’s current status or role does not allow call controls.'
      : assignmentBlocked ? 'Assign this phone interaction to yourself before starting or controlling its practice call.' : null;
  return h('section', { class: 'support-card', 'aria-labelledby': 'practice-call-heading' },
    h('div', { class: 'support-card-head' },
      h('div', {}, h('h2', { id: 'practice-call-heading' }, 'Phone controls'), h('p', {}, 'Adapted from JAWN’s call-control workflow; simulation only.')),
      chip(stateText, active ? 'support-chip-warn' : '')),
    reason ? h('p', { class: 'support-panel-warning' }, reason) : null,
    active && call?.state === 'practice_connected'
      ? h('div', { class: 'support-form-grid support-call-transfer' }, field('Warm transfer to', recipient, 'Transfers ownership to another active staff member.'))
      : null,
    h('div', { class: 'support-actions' }, ...actions),
    h('p', { class: 'support-muted support-call-note' }, 'No provider is connected. These controls do not dial, hold, transfer, or end a real call. No audio, transcript, phone number, or caller identity is collected.'));
}
async function practiceCallAction(item, action, assignedTo) {
  try {
    const body = { action };
    if (action === 'warm_transfer') body.assignedTo = assignedTo;
    state.detail = await api(`/api/support/interactions/${encodeURIComponent(item.id)}/calls`, { method: 'POST', body });
    await loadWorkspaceKeepDetail(item.id);
    showNotice('success', 'Practice call updated', 'Only a synthetic call-control event was recorded.');
  } catch (error) {
    showNotice('error', 'Practice call could not be updated', error.message || 'Try again.');
  }
}
function assignmentPanel(item) {
  const staff = state.data?.staff || [];
  const select = h('select', { class: 'input', id: 'assigned-staff', name: 'assignedTo' },
    option('', 'Unassigned', item.assignedTo == null),
    ...staff.map((person) => option(String(person.id), person.displayName, String(person.id) === String(item.assignedTo))));
  const assign = button('Assign', () => patchInteraction(item, { action: 'assign', assignedTo: select.value ? Number(select.value) : null }), 'support-button support-button-secondary');
  const handoff = button('Hand off', () => {
    if (!select.value) { select.setCustomValidity('Choose a staff member for handoff.'); select.reportValidity(); select.setCustomValidity(''); return; }
    patchInteraction(item, { action: 'handoff', assignedTo: Number(select.value) });
  }, 'support-button support-button-secondary');
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Ownership & handoff'), h('p', {}, 'Keep the next responsible person visible. Escalations require an administrator to assign or resolve.'))),
    h('div', { class: 'support-toolbar' }, field('Assign to', select), h('div', { class: 'support-actions' }, assign, handoff)));
}
function preferencesPanel(item) {
  const language = h('select', { class: 'input', id: 'pref-language' }, ...Object.entries(labels.language).map(([value, label]) => option(value, label, item.language === value)));
  const accessibility = h('select', { class: 'input', id: 'pref-accessibility' }, ...Object.entries(labels.accessibility).map(([value, label]) => option(value, label, item.accessibility === value)));
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Communication preferences'), h('p', {}, 'Set language and accessibility for the synthetic interaction.'))),
    h('div', { class: 'support-form-grid' }, field('Language', language), field('Accessibility', accessibility)),
    h('div', { class: 'support-actions', style: 'margin-top:14px' }, button('Save preferences', () => patchInteraction(item, { action: 'preferences', language: language.value, accessibility: accessibility.value }))));
}
function workflowPanel(item) {
  const actions = [];
  if (item.status !== 'escalated' && item.status !== 'resolved') actions.push(button('Escalate', () => patchInteraction(item, { action: 'escalate' }), 'support-button support-button-secondary'));
  if (item.status !== 'resolved') actions.push(button('Resolve', () => patchInteraction(item, { action: 'resolve' }), 'support-button'));
  if (item.status === 'resolved') actions.push(button('Reopen', () => patchInteraction(item, { action: 'reopen' }), 'support-button support-button-secondary'));
  return h('section', { class: 'support-card' },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Workflow'), h('p', {}, 'Caseworkers may escalate. Resolution follows agency permissions.'))),
    h('div', { class: 'support-actions' }, ...actions));
}
async function patchInteraction(item, body) {
  try {
    const result = await api(`/api/support/interactions/${encodeURIComponent(item.id)}`, { method: 'PATCH', body });
    state.detail = result;
    await loadWorkspaceKeepDetail(item.id);
    showNotice('success', 'Interaction updated', 'The latest workflow state is shown below.');
  } catch (error) { showNotice('error', 'Could not update interaction', error.message || 'Try again.'); }
}
async function loadWorkspaceKeepDetail(id) {
  try {
    state.data = await loadSupportData();
    state.detail = await api(`/api/support/interactions/${encodeURIComponent(id)}`);
    render();
  } catch (error) {
    state.detail = null;
    state.view = 'overview';
    render();
    showNotice('error', 'Could not refresh interaction', error.message || 'Interaction details have been cleared.');
  }
}
function historyPanel(item) {
  const events = item.history || [];
  const list = events.length ? h('ol', { class: 'support-history' }, ...events.map((entry) => {
    const details = [entry.actorId ? `Staff ${entry.actorId}` : 'System'];
    if (!item.contentLocked && entry.templateId) details.push(`Template: ${(state.data.templates || []).find((t) => t.id === entry.templateId)?.label || entry.templateId}`);
    if (entry.outcome) details.push(textVal(entry, 'outcome'));
    return h('li', {}, h('time', { datetime: entry.at || '' }, dateTime(entry.at)), h('strong', {}, labels.event[entry.event] || entry.event || 'Activity'), h('small', {}, details.join(' · ')));
  })) : h('div', { class: 'support-empty' }, h('strong', {}, 'No history yet'), h('p', {}, 'Recorded actions appear here; reply text is never copied into history or audit records.'));
  return h('section', { class: 'support-card' }, h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'History'), h('p', {}, item.contentLocked ? 'Template details are hidden for this locked interaction.' : 'Audit events only; reply text is kept separate.'))), list);
}
function policyView() {
  const policy = state.data.policy;
  const tz = h('input', { class: 'input input-wide', type: 'text', id: 'policy-timezone', value: policy.timeZone, required: true, maxlength: '80', autocomplete: 'off' });
  const opens = h('input', { class: 'input', type: 'time', id: 'policy-opens', value: policy.opens, required: true });
  const closes = h('input', { class: 'input', type: 'time', id: 'policy-closes', value: policy.closes, required: true });
  const reviewInterval = h('input', {
    class: 'input', type: 'number', id: 'policy-guidance-review-interval',
    value: policy.guidanceReviewIntervalDays, min: '1', max: '3650', step: '1', required: true,
  });
  const days = h('fieldset', { class: 'support-policy-days' }, h('legend', {}, 'Response days'), ...weekdayNames.map((day) => {
    const input = h('input', { type: 'checkbox', name: 'days', value: String(day.value), checked: policy.days.includes(day.value) });
    return h('label', {}, input, h('span', {}, day.label));
  }));
  const roles = h('fieldset', { class: 'support-policy-days' }, h('legend', {}, 'Allowed staff roles'),
    h('label', {}, h('input', { type: 'checkbox', checked: true, disabled: true }), h('span', {}, 'Administrator (always retained)')),
    h('label', {}, h('input', { type: 'checkbox', name: 'caseworker-role', checked: policy.allowedRoles.includes('caseworker') }), h('span', {}, 'Caseworker')));
  const form = h('form', { class: 'support-card', onsubmit: async (event) => {
    event.preventDefault();
    const selectedDays = [...form.querySelectorAll('input[name=days]:checked')].map((input) => Number(input.value));
    const allowedRoles = ['admin'];
    if (form.querySelector('[name=caseworker-role]').checked) allowedRoles.push('caseworker');
    const body = {
      timeZone: tz.value.trim(), days: selectedDays, opens: opens.value, closes: closes.value, allowedRoles,
      guidanceReviewIntervalDays: Number(reviewInterval.value),
    };
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      await api('/api/support/policy', { method: 'PUT', body });
      state.data = await loadSupportData();
      showNotice('success', 'Support settings saved', 'Response hours and guidance review interval have been updated.');
      state.view = 'policy'; render();
    } catch (error) { showNotice('error', 'Could not save support settings', error.message || 'Check the values and try again.'); submit.disabled = false; }
  } },
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Response hours'), h('p', {}, 'These are staff response windows only; they do not activate a live contact center.'))),
    h('div', { class: 'support-form-grid' }, field('Time zone', tz, 'Use a valid IANA time-zone name, such as America/Chicago.'), field('Opens', opens), field('Closes', closes)),
    h('hr', { class: 'support-section-divider' }),
    h('div', { class: 'support-card-head' }, h('div', {}, h('h2', {}, 'Agency guidance review'), h('p', {}, 'Approved guidance is flagged overdue after this many days from its source review date.'))),
    field('Review interval (days)', reviewInterval, 'Choose a whole number from 1 to 3650 days. A newly approved revision starts a new interval.'),
    h('hr', { class: 'support-section-divider' }), days, roles,
    h('div', { class: 'support-actions' }, h('button', { type: 'submit', class: 'support-button' }, 'Save support settings')));
  return h('div', { class: 'support-main' },
    topHead('Support settings', 'Administrator controls for response hours and agency guidance review.'),
    h('div', { class: 'support-panel-warning' }, 'Synthetic mode is fixed. This setting does not enable external contact, recording, or actual legal notice delivery.'),
    form,
    replyContentPolicyPanel());
}
function replyContentPolicyPanel() {
  const policy = state.data.replyContentPolicy || { encryptionAvailable: false, active: null, pending: null };
  const purpose = h('textarea', { class: 'input', id: 'reply-policy-purpose', rows: 3, maxlength: '500', required: true },
    policy.pending?.purpose || '');
  const roles = h('fieldset', { class: 'support-policy-days' },
    h('legend', {}, 'Staff roles allowed to review replies'),
    ...[
      ['admin', 'Agency administrators'],
      ['caseworker', 'Caseworkers'],
    ].map(([value, label]) => h('label', {},
      h('input', { type: 'checkbox', name: 'reply-access-role', value, checked: policy.pending?.accessRoles?.includes(value) ?? true }),
      h('span', {}, label))));
  const retentionDays = h('input', {
    class: 'input', type: 'number', id: 'reply-policy-retention-days', min: '1', max: '3650', step: '1', required: true,
    value: policy.pending?.retentionDays ?? 30,
  });
  const form = h('form', { class: 'support-card', onsubmit: async (event) => {
    event.preventDefault();
    const accessRoles = [...form.querySelectorAll('input[name=reply-access-role]:checked')].map((input) => input.value);
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      state.data = await api('/api/support/reply-content-policy', {
        method: 'POST', body: { purpose: purpose.value.trim(), accessRoles, retentionDays: Number(retentionDays.value) },
      });
      showNotice('success', 'Policy submitted for independent review', 'Message retention remains off until a different agency administrator approves it.');
      render();
    } catch (error) { showNotice('error', 'Policy was not submitted', error.message || 'Check the values and try again.'); submit.disabled = false; }
  } },
    h('div', { class: 'support-card-head' }, h('div', {},
      h('h2', {}, 'Inbound reply content and retention'),
      h('p', {}, 'Message bodies are off by default. A second agency administrator must approve the purpose, permitted roles, and expiry schedule.'))),
    !policy.encryptionAvailable ? h('div', { class: 'support-panel-warning' }, 'Reply retention is unavailable because the server encryption key is not configured.') : null,
    policy.active ? h('div', { class: 'support-facts' },
      fact('Status', 'Approved'),
      fact('Purpose', policy.active.purpose),
      fact('Authorized roles', policy.active.accessRoles.join(', ')),
      fact('Retention', `${policy.active.retentionDays} days`),
      fact('Approved by', policy.active.reviewedBy || 'Agency administrator')) : h('p', { class: 'support-muted' }, 'No approved inbound-reply retention policy is active.'),
    policy.pending ? h('div', { class: 'support-panel-warning' },
      h('strong', {}, 'Awaiting independent approval'),
      h('p', {}, `Purpose: ${policy.pending.purpose}`),
      h('p', {}, `Access: ${policy.pending.accessRoles.join(', ')} · Expiry: ${policy.pending.retentionDays} days`),
      h('p', {}, `Submitted by ${policy.pending.submittedBy || 'agency administrator'}.`),
      String(policy.pending.submittedById) === String(state.session?.user?.id)
        ? h('p', {}, 'The submitting administrator cannot approve their own policy.')
        : h('div', { class: 'support-actions' },
          button('Approve policy', () => reviewReplyContentPolicy(policy.pending.id, 'approve'), 'support-button'),
          button('Reject policy', () => reviewReplyContentPolicy(policy.pending.id, 'reject'), 'support-button support-button-secondary'))) : null,
    policy.active ? h('div', { class: 'support-actions' }, button('Disable retention and remove stored replies',
      async () => {
        try {
          state.data = await api('/api/support/reply-content-policy/disable', { method: 'POST', body: {} });
          hideReplyContent();
          showNotice('success', 'Reply retention disabled', 'Stored inbound reply content has been removed from this agency’s active database.');
          render();
        } catch (error) { showNotice('error', 'Retention was not disabled', error.message || 'Try again.'); }
      }, 'support-button support-button-secondary')) : null,
    h('hr', { class: 'support-section-divider' }),
    h('p', { class: 'support-muted' }, 'Only encrypted inbound reply text is retained. Sender and destination numbers, raw webhook payloads, and message text are never copied to audit records.'),
    h('div', { class: 'support-form-grid' },
      field('Approved purpose', purpose, 'State why staff need the inbound message content.'),
      field('Retention schedule (days)', retentionDays, 'Choose a maximum from 1 to 3650 days. Expiration is calculated from receipt.')),
    roles,
    h('div', { class: 'support-actions' },
      h('button', { type: 'submit', class: 'support-button', disabled: !policy.encryptionAvailable || Boolean(policy.pending) }, 'Submit for independent approval')));
  return form;
}
async function reviewReplyContentPolicy(id, decision) {
  try {
    state.data = await api(`/api/support/reply-content-policy/${encodeURIComponent(id)}/review`, { method: 'POST', body: { decision } });
    showNotice('success', `Policy ${decision === 'approve' ? 'approved' : 'rejected'}`, decision === 'approve'
      ? 'Future replies may be retained only under this approved agency policy.'
      : 'Inbound reply content retention remains disabled.');
    render();
  } catch (error) { showNotice('error', 'Policy review could not be saved', error.message || 'Try again.'); }
}
function render() {
  if (!state.data) return;
  const body = state.view === 'policy' && state.data.canConfigure && isAdmin() ? policyView() :
    state.view === 'contact-center' ? contactCenterView() :
    state.view === 'appointments' ? appointmentsView() :
    state.view === 'guidance' ? guidanceView() :
    state.view === 'compliance' ? complianceView() :
    state.view === 'performance' ? performanceView() :
    state.view === 'detail' ? detailView(state.detail) : overview();
  root.replaceChildren(h('div', { class: 'support-layout' },
    h('aside', { class: 'support-rail', 'aria-label': 'Support navigation and safety' }, ...Array.from(banner().children[0].children)),
    body));
  // The rail is rebuilt independently above so that the primary content remains a single-column flow.
}

async function start() {
  try {
    state.session = await requireStaff();
  } catch (error) {
    loading.hidden = true;
    page.hidden = false;
    root.replaceChildren(h('section', { class: 'support-role-block', role: 'alert' },
      h('span', { class: 'support-eyebrow' }, 'Staff session unavailable'),
      h('h1', {}, 'Sign-in is required'),
      h('p', {}, error.message || 'Refresh the page or sign in again.')));
    return;
  }
  applyAgencyBranding(state.session);
  wireSignOut(document.getElementById('sign-out'));
  document.getElementById('agency-title').textContent = `${state.session.agencyName} Support`;
  document.getElementById('support-actor').textContent = `${state.session.user.displayName}${state.session.user.isOwner ? ' · Agency owner' : ''}`;
  document.title = `${state.session.agencyName} support tools`;
  loading.hidden = true;
  page.hidden = false;
  await loadWorkspace();
}
start();
