import React, { useState } from 'react';
import { ResidentVitaScreening } from './ResidentVitaScreening.jsx';

const locator = 'https://freetaxassistance.for.irs.gov/s/sitelocator';

export function ResidentTaxHelp({ request }) {
  const [taxYear, setTaxYear] = useState('');
  const [opened, setOpened] = useState(false);
  const calendarYear = new Date().getFullYear();
  return (
    <details className="resident-state-panel benefit-interview resident-tax-help"
      onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
      <summary>Find free tax preparation</summary>
      <div className="benefit-interview-field">
        <label htmlFor="resident-tax-year">Which federal tax year do you need help with?</label>
        <select className="input" id="resident-tax-year" value={taxYear} onChange={(event) => setTaxYear(event.target.value)}>
          <option value="">Choose a tax year (optional)</option>
          {[calendarYear, calendarYear - 1, calendarYear - 2, calendarYear - 3].map((year) => <option key={year}>{year}</option>)}
          <option value="an earlier year">An earlier year</option>
        </select>
      </div>
      <p>
        Search by ZIP code on the IRS site. Before you go, call the site you choose and ask whether it can help with{' '}
        {taxYear ? `tax year ${taxYear}` : 'your tax year'}. Site hours and services vary.
      </p>
      <a className="usa-button button button-secondary" href={locator} target="_blank" rel="noopener noreferrer">
        Find a VITA or TCE site (opens in a new tab)
      </a>
      <p>Opening the IRS locator does not send your answers, agency, or selected tax year. It is not a referral, appointment, or tax filing.</p>
      {opened && <ResidentVitaScreening request={request} showPracticeLink />}
    </details>
  );
}
