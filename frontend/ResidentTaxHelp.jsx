import React, { useState } from 'react';
import { ResidentVitaScreening } from './ResidentVitaScreening.jsx';
import { taxYearChoices } from './taxYearChoices.js';

const locator = 'https://freetaxassistance.for.irs.gov/s/sitelocator';

export function ResidentTaxHelp({ request }) {
  const [taxYear, setTaxYear] = useState('');
  const [opened, setOpened] = useState(false);
  return (
    <details className="fold fold-alone resident-tax-help"
      onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
      <summary><span className="fold-title">Free tax help</span></summary>
      <div className="fold-body">
      <div className="benefit-interview-field">
        <label htmlFor="resident-tax-year">Which tax year?</label>
        <select className="input" id="resident-tax-year" value={taxYear} onChange={(event) => setTaxYear(event.target.value)}>
          <option value="">Any year</option>
          {taxYearChoices().map((year) => <option key={year}>{year}</option>)}
          <option value="an earlier year">An earlier year</option>
        </select>
      </div>
      <p>
        Search by ZIP code. Call before you go and ask about {taxYear ? `tax year ${taxYear}` : 'your tax year'}.
      </p>
      <a className="usa-button button button-secondary" href={locator} target="_blank" rel="noopener noreferrer">
        Find a free tax site (IRS, new tab)
      </a>
      {opened && <ResidentVitaScreening request={request} showPracticeLink />}
      </div>
    </details>
  );
}
