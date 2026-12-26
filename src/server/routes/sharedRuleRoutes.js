import { AppError } from '../../errors.js';
import { listRuleChanges } from '../../rules/shared/ruleChangeHistory.js';
import { easternDay } from '../../rules/shared/dates.js';
import { RULE_CHANGE_KINDS } from '../../rules/shared/ruleChanges.js';
import { installedSharedRules } from '../../rules/shared/release.js';

const CHANGE_FILTERS = ['jurisdiction', 'program', 'kind', 'offset', 'limit'];

export function registerSharedRuleRoutes({ route, cases, readJson, agencyRuntime, clock }) {
  route('GET', '/api/shared-rules', async (_match, request, user) => {
    const query = new URL(request.url, 'http://localhost').searchParams;
    const number = (name, fallback) => query.has(name) && query.get(name) !== '' ? Number(query.get(name)) : fallback;
    return { status: 200, body: cases.listSharedRules({
      program: query.get('program'), ...(query.has('jurisdiction') ? { jurisdiction: query.get('jurisdiction') } : {}),
      offset: number('offset', 0), limit: number('limit', 50),
    }, user) };
  });
  // Rule changes are public law and hold no case or person, so any signed-in staff member can read them.
  route('GET', '/api/shared-rules/changes', async (_match, request) => {
    const query = new URL(request.url, 'http://localhost').searchParams;
    const invalid = () => new AppError(400, 'invalid_rule_change_filter', 'Choose a listed jurisdiction, program and kind of change.');
    if ([...query.keys()].some((key) => !CHANGE_FILTERS.includes(key) || query.getAll(key).length !== 1)) throw invalid();
    const whole = (name, fallback, most) => {
      const value = query.has(name) ? Number(query.get(name)) : fallback;
      if (!Number.isSafeInteger(value) || value < 0 || value > most) throw invalid();
      return value;
    };
    const release = installedSharedRules();
    const known = (id) => { try { return Boolean(release.jurisdictionChain(id)); } catch { return false; } };
    // Staff start at their own agency's jurisdiction. "all" shows every jurisdiction.
    const home = agencyRuntime().profile.stateCode;
    const asked = query.get('jurisdiction') ?? (home && known(home) ? home : 'all');
    const kind = query.get('kind') ?? '';
    if (asked !== 'all' && !known(asked) || kind && !RULE_CHANGE_KINDS.includes(kind) || (query.get('program') ?? '').length > 200) throw invalid();
    const today = easternDay(clock());
    return { status: 200, body: { today, ...listRuleChanges({
      jurisdiction: asked === 'all' ? '' : asked, program: query.get('program') ?? '', kind,
      offset: whole('offset', 0, 1_000_000), limit: whole('limit', 25, 100),
    }, { today }) } };
  });
  route('POST', '/api/shared-rules/resolve', async (_match, request, user) => ({
    status: 200, body: cases.readSharedRule(await readJson(request), user),
  }));
  route('POST', '/api/shared-rules/policy-tests', async (_match, request, user) => ({
    status: 201, body: await cases.evaluateSharedRules(await readJson(request), user),
  }));
  route('GET', '/api/shared-rules/policy-tests/([a-f0-9-]{36})', async (match, _request, user) => ({
    status: 200, body: cases.readSharedRuleTest(match[1], user),
  }));
}
