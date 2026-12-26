export const validRuleDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
/** Federal rules start on Eastern time dates, so a day here follows that clock and not the server's. */
export const easternDay = (moment) => moment.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
/** A date the way staff read it, such as "January 1, 2027". */
export const longDate = (value) => new Date(`${value}T00:00:00Z`)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
