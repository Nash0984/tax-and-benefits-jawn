export class SharedRuleError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SharedRuleError';
    this.code = code;
    this.details = details;
  }
}

export const ruleCode = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';
