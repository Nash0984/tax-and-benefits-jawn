/** The federal tax years a resident can ask about: the four most recent years that have ended, newest first. */
export function taxYearChoices(today = new Date()) {
  const lastTaxYear = today.getFullYear() - 1;
  return [lastTaxYear, lastTaxYear - 1, lastTaxYear - 2, lastTaxYear - 3];
}
