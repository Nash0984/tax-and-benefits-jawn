// Upper limits on SNAP facts at every input edge (MCP tools, the case page, the program intake and payroll sources).
// These are sanity bounds, not legal limits: no regulation caps household size or income. They keep impossible
// entries out with a clear 400 message instead of a calculation for a 1,000-person household or a server error.
// Households of 18 or more already reach the capped maximum allotment, so 30 leaves room above every real cap.
// The dollar limit is the bound the calculator inputs had before the Replit Agent commits of 2026-11-26 removed it.
export const MAXIMUM_HOUSEHOLD_SIZE = 30;
export const MAXIMUM_MONTHLY_DOLLARS = 1_000_000;
export const MAXIMUM_MONTHLY_CENTS = MAXIMUM_MONTHLY_DOLLARS * 100;
