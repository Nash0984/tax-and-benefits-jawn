import React from 'react';
import './BenefitInterviewQuestions.css';

export function InterviewQuestion({ field, value, onChange }) {
  const id = `interview-${field.key}`;
  const helpId = `${id}-help`;
  const descriptions = [
    field.source?.jurisdictionCode ? `Applies to ${field.source.jurisdictionCode}.` : '',
    field.helpText || '',
  ].filter(Boolean);
  const props = {
    id,
    name: field.key,
    value: value ?? '',
    required: Boolean(field.required),
    'aria-describedby': descriptions.length ? helpId : undefined,
    onChange: (event) => onChange(field.key, event.target.value),
  };
  return (
    <div className="benefit-interview-field">
      <label htmlFor={id}>{field.label}{field.required ? ' (required)' : ''}</label>
      {field.type === 'choice' ? (
        <select className="input" {...props}>
          <option value="">Choose an answer</option>
          {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      ) : (
        <input className="input" {...props} {...(field.type === 'text'
          ? { type: 'text', maxLength: 80, autoComplete: 'off' }
          : {
            type: 'number',
            inputMode: field.type === 'currency' ? 'decimal' : 'numeric',
            step: field.type === 'currency' ? '0.01' : '1',
            min: field.min ?? (['integer', 'currency'].includes(field.type) ? undefined : 0),
            max: field.max ?? undefined,
          })} />
      )}
      {descriptions.length > 0 && <p className="benefit-interview-help" id={helpId}>{descriptions.join(' ')}</p>}
    </div>
  );
}

export function UnavailablePrograms({ programs = [] }) {
  if (!programs.length) return null;
  return (
    <section className="benefit-interview-unavailable" aria-labelledby="interview-unavailable-heading">
      <h4 id="interview-unavailable-heading">Programs not available to select</h4>
      <p>These program and jurisdiction configurations are unresolved. This does not indicate eligibility or ineligibility.</p>
      <ul>
        {programs.map((program, index) => (
          <li key={`${program.programCode}-${program.jurisdictionCode}-${index}`}>
            <strong>{program.name || program.programCode}</strong>
            {' · '}{program.jurisdictionCode}: {program.reason}
          </li>
        ))}
      </ul>
    </section>
  );
}
