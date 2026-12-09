function isAnswered(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

function toNumber(value) {
  if (!isAnswered(value)) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function evaluateCondition(condition, answers = {}) {
  if (!condition) return true;
  if (Array.isArray(condition.all)) {
    return condition.all.every((clause) => evaluateCondition(clause, answers));
  }
  if (Array.isArray(condition.any)) {
    return condition.any.some((clause) => evaluateCondition(clause, answers));
  }
  if (condition.not) {
    return !evaluateCondition(condition.not, answers);
  }
  const value = answers?.[condition.fact];
  if (condition.answered === true) return isAnswered(value);
  if (condition.answered === false) return !isAnswered(value);
  if (Object.hasOwn(condition, 'equals')) {
    return isAnswered(value) && String(value) === String(condition.equals);
  }
  if (Object.hasOwn(condition, 'notEquals')) {
    return isAnswered(value) && String(value) !== String(condition.notEquals);
  }
  if (Array.isArray(condition.in)) {
    return isAnswered(value) && condition.in.map(String).includes(String(value));
  }
  if (Array.isArray(condition.notIn)) {
    return isAnswered(value) && !condition.notIn.map(String).includes(String(value));
  }
  if (Object.hasOwn(condition, 'gte')) {
    const num = toNumber(value);
    return num !== null && num >= condition.gte;
  }
  if (Object.hasOwn(condition, 'gt')) {
    const num = toNumber(value);
    return num !== null && num > condition.gt;
  }
  if (Object.hasOwn(condition, 'lte')) {
    const num = toNumber(value);
    return num !== null && num <= condition.lte;
  }
  if (Object.hasOwn(condition, 'lt')) {
    const num = toNumber(value);
    return num !== null && num < condition.lt;
  }
  if (condition.truthy === true) {
    return value === true || String(value) === 'Yes';
  }
  if (condition.falsy === true) {
    return value === false || String(value) === 'No';
  }
  return true;
}

export function fieldApplies(field, programs = [], answers = {}) {
  const programMatch = !field.programs?.length
    || field.programs.some((code) => programs.includes(code));
  if (!programMatch) return false;
  if (field.when && !evaluateCondition(field.when, answers)) return false;
  return true;
}
