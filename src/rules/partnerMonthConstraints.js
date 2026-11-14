// Domain compiler, separate from policy values. The threshold comes from the
// versioned rule package; no benefit eligibility or time-limit decision is made.
export function partnerMonthBounds(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new TypeError('Invalid evidence month.');
  const end = new Date(`${month}-01T00:00:00.000Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  return { first: `${month}-01`, last: end.toISOString().slice(0, 10) };
}

export function compilePartnerMonth({ c, integer, derived, facts, rules }) {
  const { first, last } = partnerMonthBounds(facts.month);
  if (!Array.isArray(facts.records) || facts.records.length > 500
    || !Number.isSafeInteger(rules.monthlyHoursRequired) || rules.monthlyHoursRequired < 1) {
    throw new TypeError('Invalid partner evidence input.');
  }
  const day = (value) => {
    const parsed = Date.parse(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) throw new TypeError('Invalid evidence date.');
    return Math.trunc(parsed / 86400000);
  };
  const targetMonth = integer('reporting_month', Number(facts.month.slice(0, 4)) * 12 + Number(facts.month.slice(5)));
  const firstDay = integer('reporting_first_day', day(first));
  const lastDay = integer('reporting_last_day', day(last));
  const threshold = integer('monthly_hours_required', rules.monthlyHoursRequired);
  const hours = [];
  const exemptions = [];
  for (const [index, record] of facts.records.entries()) {
    if (!['hours', 'exemption'].includes(record.recordType)
      || !['pending', 'approved', 'declined'].includes(record.reviewStatus) || typeof record.superseded !== 'boolean') {
      throw new TypeError('Invalid evidence record.');
    }
    const approved = integer(`approved_${index}`, record.reviewStatus === 'approved' ? 1 : 0);
    const replaced = integer(`superseded_${index}`, record.superseded ? 1 : 0);
    const usable = c.And(approved.eq(1), replaced.eq(0));
    if (record.recordType === 'hours') {
      partnerMonthBounds(record.month);
      if (!Number.isSafeInteger(record.hours) || record.hours < 0) throw new TypeError('Invalid hours.');
      const recordMonth = integer(`month_${index}`, Number(record.month.slice(0, 4)) * 12 + Number(record.month.slice(5)));
      const amount = integer(`hours_${index}`, record.hours);
      hours.push(c.If(c.And(usable, recordMonth.eq(targetMonth)), amount, 0));
    } else {
      const start = integer(`start_${index}`, day(record.startsOn));
      const end = integer(`end_${index}`, day(record.endsOn));
      if (record.endsOn < record.startsOn) throw new TypeError('Invalid exemption period.');
      exemptions.push(c.If(c.And(usable, start.le(lastDay), end.ge(firstDay)), 1, 0));
    }
  }
  const sum = (terms) => terms.reduce((total, term) => total.add(term), c.Int.val(0));
  const totalHours = derived('approved_hours', sum(hours));
  const count = derived('approved_exemptions', sum(exemptions));
  derived('hours_deficit', c.If(count.gt(0), 0, c.If(totalHours.ge(threshold), 0, threshold.sub(totalHours))));
  // Fixed compiler result vocabulary: 0 met, 1 exemption evidence, 2 short.
  derived('outcome_code', c.If(count.gt(0), 1, c.If(totalHours.ge(threshold), 0, 2)));
}
