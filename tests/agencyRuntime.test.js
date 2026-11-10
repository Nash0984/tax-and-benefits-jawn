import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createAgencyRuntime } from '../src/iee/agencyRuntime.js';

const profiles = JSON.parse(readFileSync(new URL('../config/iee-agency-profiles.json', import.meta.url), 'utf8')).profiles;
const runtime = JSON.parse(readFileSync(new URL('../config/agency-runtime.json', import.meta.url), 'utf8'));

test('runtime binds only validated synthetic profiles to exact unique hostnames', () => {
  const configured = createAgencyRuntime({ profiles, runtime });
  assert.equal(configured.defaultAgencyId, 'synthetic-demo');
  assert.deepEqual(configured.agencies.map((agency) => agency.agencyId), ['synthetic-demo', 'synthetic-alt']);
  assert.ok(Object.isFrozen(configured.agencies));
  assert.ok(Object.isFrozen(configured.agencies[0].hostnames));
});

test('runtime refuses unconfigured agencies, duplicate hostnames, and live profiles', () => {
  assert.throws(
    () => createAgencyRuntime({ profiles, runtime: { ...runtime, defaultAgencyId: 'unknown-agency' } }),
    { code: 'invalid_agency_runtime' },
  );
  const duplicateHost = {
    ...runtime,
    agencies: runtime.agencies.map((agency, index) => index === 1 ? { ...agency, hostnames: ['localhost'] } : agency),
  };
  assert.throws(() => createAgencyRuntime({ profiles, runtime: duplicateHost }), /assigned to more than one agency/);

  const liveProfiles = profiles.map((profile, index) => index === 0
    ? { ...profile, environment: 'live', stateCode: 'CA' }
    : profile);
  assert.throws(() => createAgencyRuntime({ profiles: liveProfiles, runtime }), /Live profiles cannot be enabled/);
});
