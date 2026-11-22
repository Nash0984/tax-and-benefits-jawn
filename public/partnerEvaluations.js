import { h, api, formatDateTime } from './shared.js';
import { aiAssistanceLabel, differentRuleResult, evidenceHelp, originalRuleResult, ruleEvidenceGuideLink } from './evidence-help.js';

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
  ['input', 'Saved inputs'],
  ['ruleSnapshot', 'Rules used for this check'],
  ['reference', 'Reference calculation'],
  ['solver', 'Original Z3 record and any saved proof'],
  ['instructions', 'Instructions'],
  ['llmInput', 'Language-model input'],
  ['llmOutput', 'Language-model output'],
];
const VERIFICATION_MESSAGES = new Map([
  ['verified', ['Saved result verified', 'The saved rules support the same result: approved hours, exemption count, hours still needed, and the monthly outcome.']],
  ['result_mismatch', ['Saved result did not match', 'The saved rules did not reproduce the recorded result. Ask your agency’s support team to review this evaluation before relying on it.']],
  ['invalid_archive', ['Saved evidence could not be confirmed', 'Ask your agency’s support team to review this evaluation before relying on it.']],
  ['constraints_format_unavailable', ['Saved rules could not be read', 'This check cannot read the format used to save the rules. Ask your agency’s support team to review this evaluation.']],
  ['inconclusive', ['Check did not reach a result', 'Try again. If the check still cannot finish, ask your agency’s support team to review this evaluation.']],
]);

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
  return h('details', { class: 'pe-proof-part' }, h('summary', {}, name), pre);
}

function savedResultCheck(path) {
  const button = h('button', { type: 'button', class: 'button button-secondary pe-proof-button' }, 'Verify saved result');
  const status = h('div', { class: 'pe-verification-status', role: 'status', 'aria-atomic': 'true' });
  const versions = h('div', { class: 'pe-verification-versions' });
  const unavailable = VERIFICATION_MESSAGES.get('inconclusive');
  let checking = false;
  button.addEventListener('click', async () => {
    if (checking) return;
    checking = true;
    button.setAttribute('aria-disabled', 'true');
    versions.replaceChildren();
    status.replaceChildren(h('p', {}, 'Checking the saved result…'));
    const show = ([heading, text]) => status.replaceChildren(h('strong', {}, heading), h('p', {}, text));
    try {
      const result = await api(`${path}/verify`);
      show(VERIFICATION_MESSAGES.get(result?.status) ?? unavailable);
      if (result?.proofStatus === 'proof_format_unavailable') {
        status.append(h('p', {}, 'This check does not validate the original proof certificate.'));
      }
      if (result?.recordedSolverVersion && result?.replaySolverVersion) {
        versions.replaceChildren(h('details', {},
          h('summary', {}, 'Calculation software versions'),
          h('dl', {},
            h('dt', {}, 'Rules format'), h('dd', {}, result.compilerVersion),
            h('dt', {}, 'Original calculation software'), h('dd', {}, result.recordedSolverVersion),
            h('dt', {}, 'Software used for this check'), h('dd', {}, result.replaySolverVersion))));
      }
    } catch (error) {
      show(['Could not check the saved result', error.status === 429
        ? 'Wait a minute, then try again.'
        : error.status === 404
          ? 'This evaluation is no longer available. Refresh the evaluation history.'
          : 'Try again. If the check still cannot finish, ask your agency’s support team for help.']);
    } finally {
      checking = false;
      button.removeAttribute('aria-disabled');
    }
  });
  return h('div', { class: 'pe-verification' },
    h('p', { class: 'section-note' }, 'Check the result against the rules saved with this evaluation, not today’s rules. This won’t change any records or make a benefits decision.'),
    button, status, versions);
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
          h('strong', {}, `AI assistance: ${aiAssistanceLabel(item.llmStatus)}`),
          item.llmSummary ? h('p', {}, item.llmSummary) : h('p', {}, 'No AI summary is recorded. The rule engine calculates the result separately.'),
          item.llmFlags?.length ? h('ul', {}, item.llmFlags.map((flag) => h('li', {}, `${flag.ruleId}: ${flag.reasonCode.replaceAll('_', ' ')}. Requires staff review.`))) : null),
        h('button', { type: 'button', class: 'button button-secondary pe-proof-button',
          'aria-label': timestamp ? `View saved evidence for ${item.month}, recorded ${formatDateTime(timestamp)}` : `View saved evidence for ${item.month}` }, 'View saved evidence'));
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
    const path = `/api/admin/people/${encodeURIComponent(personId)}/rules-evaluations/${encodeURIComponent(evaluation.id)}`;
    proof.replaceChildren(h('div', { class: 'pe-loading', role: 'status' },
      h('span', { class: 'pe-skeleton pe-skeleton-title', 'aria-hidden': 'true' }),
      'Loading saved evidence…'));
    try {
      const result = await api(path);
      if (version !== proofVersion) return;
      const evidence = result?.evidence;
      if (!evidence || typeof evidence !== 'object') {
        proof.replaceChildren(h('div', { class: 'message message-warning', role: 'status' }, h('strong', {}, 'Saved evidence is unavailable')));
        return;
      }
      const heading = h('h3', { tabindex: -1 }, `Saved evidence for ${result.month}`);
      proof.replaceChildren(
        heading,
        h('p', { class: 'section-note' }, 'Opening this record does not rerun the rules, independently verify a proof, or change the partner record or staff decision.'),
        h('p', {}, `Original rule check: ${originalRuleResult(evidence.solver?.status)}`),
        h('p', {}, `Different-result check: ${differentRuleResult(evidence.solver?.uniqueness)}`),
        h('p', {}, evidence.solver?.proof ? 'Original Z3 proof saved.' : 'No original Z3 proof is recorded for this check.'),
        evidenceHelp('Saved proof or replay?', 'A saved proof holds the engine’s original steps. A replay reruns the calculation on the saved inputs and rules. An independent checker checks proof steps rather than rerunning the calculation.'),
        result.status === 'completed' ? savedResultCheck(path)
          : h('p', { class: 'section-note' }, 'Only completed evaluations have a result you can verify.'),
        h('details', {},
          h('summary', {}, 'Technical evidence'),
          ...EVIDENCE_PARTS.map(([key, label]) => evidenceBlock(label, evidence[key]))),
      );
      heading.focus();
    } catch (error) {
      if (version !== proofVersion) return;
      proof.replaceChildren(h('div', { class: 'message message-error' },
        h('strong', {}, 'Could not load saved evidence'),
        h('p', {}, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => inspect(evaluation) }, 'Try again')));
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
    h('h2', { id: 'pe-title' }, 'SNAP partner rule checks'),
    h('p', { class: 'section-note' }, 'See what the rules returned for approved partner evidence and verify a saved result without changing it. The check does not approve pending evidence or decide benefits.'),
    evidenceHelp('Which records count in this check?', 'The check uses approved records for the selected month. Pending records are shown separately so staff can see what still needs review.'),
    h('p', {}, ruleEvidenceGuideLink()),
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
