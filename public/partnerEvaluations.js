import { h, api, formatDateTime } from './shared.js';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const STALE_REASONS = {
  evidence_changed: 'Evidence or its review changed.',
  current_evidence_requires_review: 'The current evidence needs renewed review.',
  rule_package_changed: 'A different policy package is now loaded.',
  compiler_changed: 'The evaluation logic has been updated.',
  model_configuration_changed: 'The agency’s model settings changed.',
  evaluation_incomplete: 'The evaluation did not complete.',
};
const EVIDENCE_PARTS = [
  ['input', 'Approved input'],
  ['ruleSnapshot', 'Rule snapshot'],
  ['reference', 'Reference material'],
  ['solver', 'Solver proof'],
  ['instructions', 'Instructions'],
  ['llmInput', 'Language-model input'],
  ['llmOutput', 'Language-model output'],
];

const latestLedgerMonth = (ledger) => {
  const months = (ledger?.monthlyStatus?.months ?? [])
    .map((item) => item.month)
    .filter((month) => typeof month === 'string' && MONTH_PATTERN.test(month))
    .sort()
    .reverse();
  return months[0] ?? new Date().toISOString().slice(0, 7);
};

const evaluationPath = (personId, month) =>
  `/api/admin/people/${encodeURIComponent(personId)}/rules-evaluations?month=${encodeURIComponent(month)}`;

function statusLabel(evaluation) {
  if (evaluation.status === 'failed') return 'Failed';
  if (evaluation.status === 'started') return 'In progress';
  if (evaluation.outcome === 'met') return 'Hours met';
  if (evaluation.outcome === 'exempt') return 'Exemption evidence recorded';
  if (evaluation.outcome === 'short') return 'Hours short';
  return 'Completed';
}

function evidenceBlock(name, value) {
  const pre = h('pre', { class: 'pe-proof-json' });
  try {
    pre.textContent = JSON.stringify(value ?? null, null, 2);
  } catch {
    pre.textContent = String(value);
  }
  return h('section', { class: 'pe-proof-part' }, h('h4', {}, name), pre);
}

export function partnerEvaluationsPanel(personId, ledger) {
  const section = h('section', { class: 'section pe-panel', 'aria-labelledby': 'pe-title' });
  const approvedCount = (ledger?.entries ?? []).filter((entry) => entry.reviewStatus === 'approved').length;
  const month = h('input', {
    class: 'input',
    id: 'pe-month',
    name: 'evaluation-month',
    type: 'month',
    value: latestLedgerMonth(ledger),
    'aria-describedby': 'pe-month-hint',
  });
  const evaluate = h('button', { class: 'button', type: 'button' }, 'Evaluate approved evidence');
  const notice = h('div', { class: 'pe-live', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const history = h('div', { class: 'pe-history', 'aria-live': 'polite' });
  const proof = h('div', { class: 'pe-proof' });
  let requestVersion = 0;
  let proofVersion = 0;
  let busy = false;

  const renderHistory = (evaluations) => {
    history.replaceChildren();
    if (!evaluations.length) {
      history.append(h('div', { class: 'pe-empty' },
        h('strong', {}, 'No evaluations recorded for this month'),
        h('span', {}, 'Run one only when you are ready to record an evaluation of approved SNAP partner records.')));
      return;
    }
    const rows = evaluations.map((item) => {
      const current = item.isCurrent === true;
      const chip = h('span', { class: `chip ${current ? 'chip-done' : 'chip-check'}` },
        current ? 'Current' : item.status === 'failed' ? 'Incomplete' : item.status === 'started' ? 'Running' : 'Stale');
      const timestamp = item.completedAt ?? item.startedAt;
      const row = h('article', { class: 'pe-history-item' },
        h('div', { class: 'pe-history-top' },
          h('div', {}, h('strong', {}, statusLabel(item)), h('span', { class: 'pe-history-meta' }, ` · ${item.program ?? 'SNAP'} · ${item.month}`)),
          chip),
        h('p', { class: 'section-note' }, timestamp ? `Recorded ${formatDateTime(timestamp)}` : 'Recorded time unavailable'),
        item.staleReasons?.length ? h('p', { class: 'pe-stale-reasons' },
          item.staleReasons.map((reason) => STALE_REASONS[reason] ?? 'This evaluation needs renewed review.').join(' ')) : null,
        item.explanation ? h('p', { class: 'pe-explanation' }, item.explanation) : null,
        h('div', { class: 'pe-eval-facts' },
          h('span', {}, `Hours ${item.hours ?? '—'} / ${item.hoursRequired ?? '—'}`),
          h('span', {}, `${item.exemptionCount ?? 0} exemptions`),
          h('span', {}, `${item.pendingRecords ?? 0} pending records`)),
        h('div', { class: 'pe-llm' },
          h('strong', {}, `Language-model status: ${item.llmStatus ?? 'not recorded'}`),
          item.llmSummary ? h('p', {}, item.llmSummary) : h('p', {}, 'No language-model summary recorded. This is separate from the deterministic solver explanation.'),
          item.llmFlags?.length ? h('ul', {}, item.llmFlags.map((flag) => h('li', {}, `${flag.ruleId}: ${flag.reasonCode.replaceAll('_', ' ')}. Requires staff review.`))) : null),
        h('button', { type: 'button', class: 'button button-secondary pe-proof-button', 'aria-label': `Inspect recorded proof for evaluation ${item.id}` }, 'Inspect recorded proof'));
      row.querySelector('.pe-proof-button').addEventListener('click', () => inspect(item));
      return row;
    });
    history.replaceChildren(...rows);
  };

  const loadHistory = async () => {
    const version = ++requestVersion;
    const selectedMonth = month.value;
    proofVersion += 1;
    proof.replaceChildren();
    if (!MONTH_PATTERN.test(selectedMonth)) {
      history.replaceChildren(h('p', { class: 'section-note', role: 'alert' }, 'Choose a valid month to view evaluation history.'));
      return;
    }
    history.replaceChildren(h('div', { class: 'pe-loading', role: 'status' },
      h('span', { class: 'pe-skeleton pe-skeleton-title', 'aria-hidden': 'true' }),
      h('span', { class: 'pe-skeleton', 'aria-hidden': 'true' }),
      'Loading evaluation history…'));
    try {
      const result = await api(evaluationPath(personId, selectedMonth));
      if (version !== requestVersion) return;
      renderHistory(Array.isArray(result?.evaluations) ? result.evaluations : []);
    } catch (error) {
      if (version !== requestVersion) return;
      history.replaceChildren(h('div', { class: 'message message-error' },
        h('strong', {}, 'Could not load evaluation history'),
        h('p', {}, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadHistory }, 'Retry history')));
    }
  };

  async function inspect(evaluation) {
    const version = ++proofVersion;
    proof.replaceChildren(h('div', { class: 'pe-loading', role: 'status' },
      h('span', { class: 'pe-skeleton pe-skeleton-title', 'aria-hidden': 'true' }),
      'Loading recorded proof…'));
    try {
      const result = await api(`/api/admin/people/${encodeURIComponent(personId)}/rules-evaluations/${encodeURIComponent(evaluation.id)}`);
      if (version !== proofVersion) return;
      const evidence = result?.evidence;
      if (!evidence || typeof evidence !== 'object') {
        proof.replaceChildren(h('div', { class: 'message message-warning' }, h('strong', {}, 'Proof evidence is unavailable')));
        return;
      }
      proof.replaceChildren(
        h('div', { class: 'pe-proof-heading' },
          h('h3', {}, `Recorded proof · evaluation ${evaluation.id}`),
          h('p', { class: 'section-note' }, 'Read-only evidence captured with this evaluation. It does not change the partner record or the human review decision.')),
        ...EVIDENCE_PARTS.map(([key, label]) => evidenceBlock(label, evidence[key])),
      );
    } catch (error) {
      if (version !== proofVersion) return;
      proof.replaceChildren(h('div', { class: 'message message-error' },
        h('strong', {}, 'Could not load recorded proof'),
        h('p', {}, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => inspect(evaluation) }, 'Retry proof')));
    }
  }

  const setBusy = (value) => {
    busy = value;
    evaluate.disabled = value || !MONTH_PATTERN.test(month.value);
    evaluate.textContent = value ? 'Evaluation in progress…' : 'Evaluate approved evidence';
    month.disabled = value;
  };

  evaluate.addEventListener('click', async () => {
    if (busy || !MONTH_PATTERN.test(month.value)) return;
    const selectedMonth = month.value;
    setBusy(true);
    notice.replaceChildren(h('p', {}, `Recording a SNAP partner-evidence evaluation for ${selectedMonth}. Your review decisions will not change.`));
    try {
      await api(`/api/admin/people/${encodeURIComponent(personId)}/rules-evaluations`, {
        method: 'POST',
        body: { month: selectedMonth },
      });
      notice.replaceChildren(h('p', {}, 'Evaluation recorded. Partner-record approvals and declines were not changed.'));
      await loadHistory();
    } catch (error) {
      const failedEvaluation = error.details?.evaluation;
      notice.replaceChildren(
        h('p', {}, `Evaluation request did not complete: ${error.message}`),
        h('p', {}, 'No partner-record decision was changed.'),
      );
      if (failedEvaluation) {
        renderHistory([failedEvaluation]);
        const refresh = h('button', { type: 'button', class: 'button button-secondary' }, 'Refresh evaluation history');
        refresh.addEventListener('click', loadHistory);
        notice.append(refresh);
      }
    } finally {
      setBusy(false);
    }
  });

  month.addEventListener('change', () => {
    setBusy(false);
    notice.replaceChildren();
    loadHistory();
  });

  section.append(...[
    h('h2', { id: 'pe-title' }, 'Audit evaluation'),
    h('p', { class: 'section-note' }, 'Review approved SNAP partner evidence with its policy sources and replayable solver proof. Keep pending evidence in view and inspect the reasoning before making a decision. Human review remains final.'),
    h('div', { class: 'pe-controls' },
      h('div', { class: 'field pe-month-field' },
        h('label', { for: 'pe-month' }, 'Evaluation month'),
        month,
        h('span', { class: 'hint', id: 'pe-month-hint' }, 'Starts at the latest month in this person’s ledger.')),
      evaluate),
    approvedCount === 0 ? h('p', { class: 'pe-no-approved' }, 'These records still await approval. An evaluation can record what is pending, but it cannot approve the evidence or make a benefits decision.') : null,
    notice,
    h('div', { class: 'pe-history-wrap' }, h('h3', {}, 'Evaluation history'), history),
    proof,
  ].filter(Boolean));
  setBusy(false);
  loadHistory();
  return section;
}
