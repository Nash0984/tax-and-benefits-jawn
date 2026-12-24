import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../authContext.jsx';
import { ResidentVitaScreening } from '../ResidentVitaScreening.jsx';
import './VitaPractice.css';

class PracticeError extends Error {
  constructor(status, result) {
    super(typeof result?.message === 'string' ? result.message : 'The request could not be completed.');
    this.status = status;
    this.code = result?.error;
  }
}

async function practiceRequest(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: body === undefined
      ? { accept: 'application/json' }
      : { accept: 'application/json', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    // Keep error details safe when a response is not JSON.
  }
  if (!response.ok) throw new PracticeError(response.status, result);
  return result;
}

const roles = {
  resident: 'Resident',
  preparer: 'Volunteer preparer',
  reviewer: 'Independent reviewer',
  coordinator: 'Site coordinator',
};

function dateLabel(value) {
  if (!value) return 'Date not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function SafeSourceLink({ source }) {
  let href = '';
  try {
    const parsed = new URL(source.url, window.location.origin);
    if (parsed.protocol === 'https:' || parsed.origin === window.location.origin) href = parsed.href;
  } catch {
    href = '';
  }
  if (!href) return <span>{source.label} <span className="vita-muted">(link unavailable)</span></span>;
  const external = new URL(href).origin !== window.location.origin;
  return <a href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
    {source.label}{external ? ' (opens in a new tab)' : ''}
  </a>;
}

function Skeleton() {
  return <div className="vita-skeleton" role="status" aria-live="polite" aria-busy="true" aria-label="Loading practice records">
    <span /><span /><span /><span />
  </div>;
}

function StageProgress({ practiceCase, guide }) {
  const stages = guide?.stages || [];
  return <section className="vita-progress" aria-labelledby="vita-progress-title">
    <div className="vita-section-title">
      <div><p className="vita-kicker">Recorded workflow</p><h3 id="vita-progress-title">Where this practice record stands</h3></div>
      <span className="vita-stage-pill">{practiceCase.stageLabel || 'Stage not labeled'}</span>
    </div>
    {stages.length > 0 ? <ol className="vita-stage-list" aria-label="Practice workflow stages">
      {stages.map((stage, index) => {
        const current = stage.id === practiceCase.stage;
        return <li key={stage.id} className={current ? 'is-current' : ''} aria-current={current ? 'step' : undefined}>
          <span className="vita-stage-mark">{current ? 'Current stage' : `Guide step ${index + 1}`}</span>
          <div><strong>{stage.label}</strong><p>{stage.description}</p><small>{stage.role}</small></div>
        </li>;
      })}
    </ol> : <p className="vita-muted">Stage guidance is not available for this record.</p>}
    <div className="vita-next-action">
      <div><strong>Next action</strong><p>{practiceCase.nextAction || 'No next action is listed for this record.'}</p></div>
      <div><strong>Who acts next</strong><p>{practiceCase.nextRole}</p></div>
    </div>
  </section>;
}

function CaseCard({ practiceCase, selected, onSelect }) {
  return <button
    type="button"
    className={`vita-case-option${selected ? ' is-selected' : ''}`}
    aria-pressed={selected}
    onClick={() => onSelect(practiceCase.id)}
  >
    <span className="vita-case-option-top"><strong>{practiceCase.stageLabel || practiceCase.phase || 'Practice record'}</strong><span>{practiceCase.mode === 'self' ? 'Self-preparation' : 'Assisted preparation'}</span></span>
    <span className="vita-case-option-meta">Record {practiceCase.id.slice(0, 8)} · Updated {dateLabel(practiceCase.updatedAt)}</span>
    <span className="vita-case-option-next">{practiceCase.nextAction || 'No next action listed'}</span>
  </button>;
}

function Guide({ guide }) {
  return <details className="vita-guide">
    <summary>Practice guide, roles and sources</summary>
    <div className="vita-guide-content">
      <div className="vita-guide-columns">
        <section aria-labelledby="vita-guide-stages"><h3 id="vita-guide-stages">Steps and responsible roles</h3>
          {guide?.stages?.length ? <ol className="vita-guide-stages">{guide.stages.map((stage) =>
            <li key={stage.id}><strong>{stage.label}</strong><p>{stage.description}</p><span>Role: {stage.role || 'Not specified'}</span></li>)}</ol>
            : <p className="vita-muted">No step guidance is available.</p>}
        </section>
        <section aria-labelledby="vita-guide-boundaries"><h3 id="vita-guide-boundaries">Limits of this test</h3>
          {guide?.boundaries?.length ? <ul className="vita-boundaries">{guide.boundaries.map((item, index) =>
            <li key={`${item.title}-${index}`}><strong>{item.title}</strong><p>{item.description}</p></li>)}</ul>
            : <p className="vita-muted">No additional boundaries are listed.</p>}
        </section>
      </div>
      <section className="vita-sources" aria-labelledby="vita-source-heading"><h3 id="vita-source-heading">Source links</h3>
        {guide?.sourceLinks?.length ? <ul>{guide.sourceLinks.map((source, index) => <li key={`${source.label}-${index}`}><SafeSourceLink source={source} /></li>)}</ul>
          : <p className="vita-muted">No source links are listed.</p>}
      </section>
      <p className="vita-evidence-note">Workflow stages, role assignments, and source references above are the practice guide returned by this site. They are guidance, not proof of a tax decision or authority to file.</p>
    </div>
  </details>;
}

export default function VitaPractice() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const [workspace, setWorkspace] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');
  const [revisionConflict, setRevisionConflict] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [checked, setChecked] = useState(false);
  const [reviewed, setReviewed] = useState([]);
  const confirmationInput = useRef(null);
  const caseTitle = useRef(null);
  const actionTrigger = useRef(null);
  const focusRecord = useRef(false);
  const selectedCase = useMemo(
    () => workspace?.cases?.find((item) => String(item.id) === String(selectedId)) || null,
    [workspace, selectedId],
  );
  const reload = useCallback(async (preferId) => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await practiceRequest('/api/vita/practice');
      setWorkspace({ ...result, cases: Array.isArray(result.cases) ? result.cases : [] });
      setSelectedId((current) => {
        const wanted = preferId ?? current;
        return result.cases.some(({ id }) => id === wanted) ? wanted : result.cases[0]?.id ?? null;
      });
      setRevisionConflict(false);
      return true;
    } catch (error) {
      setLoadError(error);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return undefined;
    if (!isSignedIn) {
      setLoading(false);
      setWorkspace(null);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setWorkspace(null);
    setPendingAction(null);
    setFeedback('');
    practiceRequest('/api/vita/practice').then((result) => {
      if (!active) return;
      setWorkspace({ ...result, cases: Array.isArray(result.cases) ? result.cases : [] });
      setSelectedId((current) => result.cases?.some((item) => String(item.id) === String(current))
        ? current : result.cases?.[0]?.id ?? null);
      setLoadError(null);
    }).catch((error) => {
      if (active) setLoadError(error);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [isLoaded, isSignedIn, userId]);

  useEffect(() => {
    if (pendingAction) confirmationInput.current?.focus();
  }, [pendingAction]);

  useEffect(() => {
    if (!loading && focusRecord.current) {
      caseTitle.current?.focus();
      focusRecord.current = false;
    }
  }, [loading]);

  async function createOrResume(mode) {
    setBusy(`create:${mode}`);
    setFeedback('');
    setLoadError(null);
    try {
      const response = await practiceRequest('/api/vita/practice', 'POST', { mode });
      setFeedback('Your practice record is ready.');
      focusRecord.current = true;
      await reload(response.case.id);
    } catch (error) {
      if (error?.status === 409) setRevisionConflict(true);
      setLoadError(error);
    } finally {
      setBusy('');
    }
  }

  async function takeAction(action) {
    if (!selectedCase) return;
    if ((action.confirmation && !checked) || (action.checks && action.checks.some(({ id }) => !reviewed.includes(id)))) return;
    const id = encodeURIComponent(String(selectedCase.id));
    setBusy(`action:${action.id}`);
    setFeedback('');
    setLoadError(null);
    setRevisionConflict(false);
    try {
      await practiceRequest(`/api/vita/practice/${id}/actions`, 'POST', {
        action: action.id,
        revision: selectedCase.revision,
        confirmed: Boolean(action.confirmation && checked),
        ...(action.checks ? { checks: reviewed } : {}),
      });
      setPendingAction(null);
      setChecked(false);
      setFeedback('Action recorded. The latest status and notice are shown below.');
      focusRecord.current = true;
      await reload();
    } catch (error) {
      if (error?.status === 409) {
        setPendingAction(null);
        setChecked(false);
        setRevisionConflict(true);
        setLoadError(error);
        focusRecord.current = true;
        const refreshed = await reload();
        if (refreshed) {
          setRevisionConflict(true);
          setFeedback('This record changed before the action could be saved. The latest record is shown; review its current stage before continuing.');
        }
      } else setLoadError(error);
    } finally {
      setBusy('');
    }
  }

  function chooseCase(id) {
    setSelectedId(id);
    setPendingAction(null);
    setChecked(false);
    setFeedback('');
  }

  if (!isLoaded) return <div className="vita-practice"><header className="vita-intro"><h1>VITA test workflow</h1></header><Skeleton /></div>;
  if (!isSignedIn) return <div className="vita-practice"><header className="vita-intro"><h1>VITA test workflow</h1><p className="vita-lead">Practice tax preparation and optional benefit screening using a fictional record.</p></header><section className="vita-state-panel" aria-labelledby="vita-sign-in-title"><h2 id="vita-sign-in-title">Sign in to continue</h2><p>Sign in with a resident or staff account assigned to this agency.</p><a className="usa-button button" href="/sign-in">Sign in</a></section></div>;

  if (loadError?.status === 401) return <div className="vita-practice"><header className="vita-intro"><h1>VITA test workflow</h1></header><section className="vita-state-panel"><h2>Sign in to continue</h2><p>Your sign-in could not be verified.</p><a className="usa-button button" href="/sign-in">Sign in</a></section></div>;
  if (loadError?.status === 403) return <div className="vita-practice"><header className="vita-intro"><h1>VITA test workflow</h1></header><section className="vita-state-panel" role="status"><h2>This service is not available to your account</h2><p>Use a resident or staff account assigned to this agency. No case information is shown.</p><a href="/">Return to agency services</a></section></div>;

  const role = workspace?.role;
  const isResident = role === 'resident';
  const benefitEndpoint = selectedCase ? `/api/vita/practice/${encodeURIComponent(String(selectedCase.id))}/benefits` : '';

  return <div className="vita-practice">
    <a className="vita-skip-link" href="#vita-practice-content">Skip to practice records</a>
    <header className="vita-intro">
      <div><p className="vita-kicker">Tax preparation practice</p><h1>VITA test workflow</h1>
        <p className="vita-lead">Move a fictional record through the steps and roles provided by your site. No real return data is used.</p></div>
      <aside className="vita-agency-context" aria-label="Current practice context"><strong>{workspace?.agencyName || 'Practice site'}</strong><span>Jurisdiction {workspace?.jurisdictionCode || 'not listed'}</span></aside>
    </header>

    <div id="vita-practice-content" tabIndex="-1">
    <div className="vita-disclosure" role="note"><strong>Practice records only</strong><span>Do not enter real tax information. This exercise never uploads documents, collects a legal signature, or sends anything to the IRS.</span></div>
    {feedback && <p className="vita-feedback" role="status">{feedback}</p>}
    {loadError && <section className="vita-alert" role="alert"><div><h2>{revisionConflict ? 'This record changed' : loadError.code === 'vita_source_unavailable' ? 'Tax-record source not connected' : 'The action could not be confirmed'}</h2><p>{revisionConflict ? 'Reload and check the current step before continuing.' : loadError.code === 'vita_source_unavailable' ? 'This agency needs an authorized tax-record source before a practice return can start.' : 'Reload to see what was saved before you try again.'}</p></div><button type="button" className="usa-button usa-button--outline button" onClick={() => reload()} disabled={loading}>{loading ? 'Reloading…' : 'Reload practice records'}</button></section>}
    {workspace?.taxRecordSourceAvailable === false && <section className="vita-alert" role="status"><div><h2>Tax-record source not connected</h2><p>This agency needs an authorized tax-record source before a practice return or screening can start.</p></div></section>}
    {loading ? <Skeleton /> : !workspace ? null : <>
      <div className="vita-role-strip"><span className="vita-role-mark" aria-hidden="true">{roles[role]?.slice(0, 1) || 'P'}</span><div><strong>{roles[role] || 'Practice role'}</strong><span>{workspace.agencyName || 'Current site'} · {workspace.jurisdictionCode || 'Jurisdiction not listed'}</span></div></div>
      <p><a href={isResident ? '/resident' : '/caseworker.html'}>{isResident ? 'Return to your applications' : 'Return to case management'}</a></p>
       {isResident ? <section className="vita-start-panel" aria-labelledby="vita-start-title"><div><p className="vita-kicker">Resident path</p><h2 id="vita-start-title">Choose how to practice</h2><p>Start or resume a self-prepared record, or practice with a volunteer preparer. Your site controls the available steps.</p></div><div className="vita-start-actions">
         <button className="usa-button button" type="button" disabled={Boolean(busy) || workspace.taxRecordSourceAvailable === false} onClick={() => createOrResume('self')}>{busy === 'create:self' ? 'Opening record…' : 'Self-preparation'}</button>
         <button className="usa-button usa-button--outline button" type="button" disabled={Boolean(busy) || workspace.taxRecordSourceAvailable === false} onClick={() => createOrResume('assisted')}>{busy === 'create:assisted' ? 'Opening record…' : 'Work with a volunteer preparer'}</button>
      </div></section> : null}

      <div className="vita-workspace-grid">
        {!isResident && <aside className="vita-case-queue" aria-labelledby="vita-queue-title"><div className="vita-section-title"><div><p className="vita-kicker">Agency test records</p><h2 id="vita-queue-title">Practice returns</h2></div><span className="vita-count">{workspace.cases.length}</span></div>
          {workspace.cases.length ? <div className="vita-case-list">{workspace.cases.map((item) => <CaseCard key={item.id} practiceCase={item} selected={item.id === selectedId} onSelect={chooseCase} />)}</div>
           : <div className="vita-empty"><h3>No records in this queue</h3><p>{workspace.taxRecordSourceAvailable ? 'There are no practice records available for this role right now.' : 'No practice record can be created until this agency connects an authorized tax-record source.'}</p></div>}
        </aside>}
        <section className={`vita-case-detail${isResident ? ' is-resident' : ''}`} aria-labelledby="vita-case-title">
          {selectedCase ? <>
            <div className="vita-detail-header"><div><p className="vita-kicker">{selectedCase.mode === 'self' ? 'Self-preparation' : 'Assisted preparation'} · Practice record</p><h2 id="vita-case-title" ref={caseTitle} tabIndex="-1">{selectedCase.stageLabel}</h2><p className="vita-case-id">Record {selectedCase.id.slice(0, 8)}</p></div></div>
            <dl className="vita-record-facts"><div><dt>Tax year</dt><dd>{selectedCase.record?.taxYear ?? 'Not provided'}</dd></div><div><dt>Annual income</dt><dd>{selectedCase.record?.annualIncome == null ? 'Not provided' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(selectedCase.record.annualIncome)}</dd></div><div><dt>Household size</dt><dd>{selectedCase.record?.householdSize ?? 'Not provided'}</dd></div><div><dt>Children</dt><dd>{selectedCase.record?.children ?? 'Not provided'}</dd></div></dl>
            <StageProgress practiceCase={selectedCase} guide={workspace.guide} />
            <section className="vita-actions" aria-labelledby="vita-actions-title"><h3 id="vita-actions-title">Available actions</h3>
              {pendingAction ? <form onSubmit={(event) => { event.preventDefault(); void takeAction(pendingAction); }}>
                {pendingAction.checks && <fieldset>
                  <legend>Review the fictional intake above</legend>
                  <p>This exercise uses one fixed record. If an item needs another look, cancel and return the record for correction.</p>
                  {pendingAction.checks.map(({ id, label }) => <label key={id} className="benefit-interview-check"><input type="checkbox" required checked={reviewed.includes(id)} onChange={() => setReviewed((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])} /> {label}</label>)}
                </fieldset>}
                <label className="benefit-interview-check"><input ref={confirmationInput} type="checkbox" required checked={checked} onChange={(event) => setChecked(event.target.checked)} /> {pendingAction.confirmation}</label>
                <div className="vita-action-list">
                  <button type="submit" className="usa-button button" disabled={!checked || Boolean(busy) || Boolean(pendingAction.checks?.some(({ id }) => !reviewed.includes(id)))}>{busy ? 'Saving action…' : pendingAction.label}</button>
                  <button type="button" className="usa-button usa-button--outline button" disabled={Boolean(busy)} onClick={() => {
                    setPendingAction(null); setChecked(false);
                    requestAnimationFrame(() => document.getElementById(actionTrigger.current)?.focus());
                  }}>Cancel</button>
                </div>
              </form> : selectedCase.actions.length ? <div className="vita-action-list">{selectedCase.actions.map((action) =>
                <button id={`vita-action-${action.id}`} key={action.id} type="button" className="usa-button button" disabled={Boolean(busy)} onClick={(event) => {
                  if (!action.confirmation) void takeAction(action);
                  else { actionTrigger.current = event.currentTarget.id; setChecked(false); setReviewed([]); setPendingAction(action); }
                }}>{busy === `action:${action.id}` ? 'Saving action…' : action.label}</button>
              )}</div> : <p className="vita-empty-inline">Nothing to do in your role at this step. See who acts next above.</p>}
            </section>
            {isResident && selectedCase.phase === 'accepted' && <section className="vita-benefits-referral" aria-labelledby="vita-benefits-title"><p className="vita-kicker">Optional next service</p><h3 id="vita-benefits-title">Benefit screening with this test record</h3><p>An accepted test acknowledgment was recorded. Screening still requires your separate permission.</p><ResidentVitaScreening key={benefitEndpoint} endpoint={benefitEndpoint} request={practiceRequest} /></section>}
            <section className="vita-recorded-events" aria-labelledby="vita-notices-title"><div className="vita-section-title"><div><p className="vita-kicker">Recorded events</p><h3 id="vita-notices-title">Notices on this record</h3></div><span className="vita-count">{selectedCase.notices?.length || 0}</span></div>
              {selectedCase.notices?.length ? <ol className="vita-notice-list">{selectedCase.notices.map((notice) => <li key={`${notice.id}:${notice.version}`}><div className="vita-notice-head"><strong>{notice.title}</strong><span>Version {notice.version} · {dateLabel(notice.at)}</span></div><p>{notice.body}</p></li>)}</ol>
                : <p className="vita-empty-inline">No notices have been recorded for this practice record.</p>}
            </section>
          </> : <div className="vita-empty vita-no-selection"><span className="vita-empty-number" aria-hidden="true">01</span><div><p className="vita-kicker">Practice record</p><h2 id="vita-case-title">{isResident ? 'No practice record yet' : 'Select a practice record'}</h2><p>{isResident ? 'Choose a preparation path above to create or resume a fictional record.' : 'Select a record from the queue to see its current stage, notices, and available actions.'}</p></div></div>}
        </section>
      </div>
      <Guide guide={workspace.guide} />
      <footer className="vita-footer-note"><strong>Role and authority</strong><span>Only the role, stage, next action, notices, and actions supplied by the practice service are shown. A practice action is not a legal determination or a filed return.</span></footer>
    </>}
    </div>
  </div>;
}
