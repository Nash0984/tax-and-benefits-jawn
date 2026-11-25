import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createAgencyRuntime } from '../src/eligibility/agencyRuntime.js';
import { agencyDemoNotice } from '../public/agencyDemo.js';
import { startTestServer } from './helpers/startTestServer.js';

const profiles = JSON.parse(readFileSync(new URL('../config/iee-agency-profiles.json', import.meta.url), 'utf8')).profiles;
const runtime = JSON.parse(readFileSync(new URL('../config/agency-runtime.json', import.meta.url), 'utf8'));

test('runtime binds only validated synthetic profiles to exact unique hostnames', () => {
  const configured = createAgencyRuntime({ profiles, runtime });
  assert.equal(configured.defaultAgencyId, null);
  assert.deepEqual(configured.neutralHostnames, ['localhost', '127.0.0.1', '[::1]']);
  assert.deepEqual(configured.agencies.slice(0, 2).map((agency) => agency.agencyId), ['synthetic-demo', 'synthetic-alt']);
  assert.equal(configured.agencies.length, 10);
  assert.equal(new Set(configured.agencies.map(({ profile }) => profile.stateCode)).size, 10);
  assert.ok(configured.agencies.every(({ verifiedHostnames }) => verifiedHostnames.length === 0));
  assert.ok(Object.isFrozen(configured.agencies));
  assert.ok(Object.isFrozen(configured.agencies[0].hostnames));
  assert.ok(Object.isFrozen(configured.agencies[0].verifiedHostnames));
});

test('only explicitly verified public hostnames are eligible for agency preview links', () => {
  const withVerifiedHostname = {
    ...runtime,
    agencies: runtime.agencies.map((agency, index) => index === 0
      ? { ...agency, verifiedHostnames: ['md-benefits.example.org'] }
      : agency),
  };
  const configured = createAgencyRuntime({ profiles, runtime: withVerifiedHostname });
  assert.deepEqual(configured.agencies[0].verifiedHostnames, ['md-benefits.example.org']);
  assert.ok(configured.agencies[0].hostnames.includes('md-benefits.example.org'));

  for (const hostname of ['maryland-demo.localhost', 'agency.example.test', '*.example.org', 'UPPER.example.org']) {
    const invalidHostname = {
      ...runtime,
      agencies: runtime.agencies.map((agency, index) => index === 0
        ? { ...agency, verifiedHostnames: [hostname] }
        : agency),
    };
    assert.throws(() => createAgencyRuntime({ profiles, runtime: invalidHostname }), { code: 'invalid_agency_runtime' }, hostname);
  }

  const duplicate = {
    ...withVerifiedHostname,
    agencies: withVerifiedHostname.agencies.map((agency, index) => index === 1
      ? { ...agency, verifiedHostnames: ['md-benefits.example.org'] }
      : agency),
  };
  assert.throws(() => createAgencyRuntime({ profiles, runtime: duplicate }), /assigned to more than one agency/);
});

test('jurisdiction demos have distinct state scopes and keep all provider receipt disabled', () => {
  const configured = createAgencyRuntime({ profiles, runtime });
  assert.deepEqual(configured.agencies.slice(0, 2).map(({ profile }) => [profile.displayName, profile.stateCode]), [
    ['Maryland Benefits Network (Development)', 'MD'],
    ['Pennsylvania Benefits Network (Development)', 'PA'],
  ]);
  for (const agency of configured.agencies) {
    assert.equal(agency.profile.environment, 'synthetic');
    assert.equal(agency.profile.programs.SNAP.ieeAdapterId, 'synthetic-snap');
    assert.equal(agency.profile.programs.MEDICAID.enabled, false);
    assert.equal(agency.inboundSmsEnabled, false);
    assert.deepEqual(agency.inboundPhoneNumbers, []);
    assert.equal(agency.options.helpPhone, '');
  }
  assert.notEqual(configured.agencies[0].profile.branding.primaryColor, configured.agencies[1].profile.branding.primaryColor);
});

test('named demo hosts and legacy aliases return the correct public agency metadata', async (t) => {
  const app = await startTestServer({ multiAgency: true, signedIn: false });
  t.after(() => app.close());
  for (const [host, agencyId, stateCode, agencyName] of [
    ['maryland-demo.localhost', 'synthetic-demo', 'MD', 'Maryland Benefits Network (Development)'],
    ['synthetic-demo.localhost', 'synthetic-demo', 'MD', 'Maryland Benefits Network (Development)'],
    ['pennsylvania-demo.localhost', 'synthetic-alt', 'PA', 'Pennsylvania Benefits Network (Development)'],
    ['synthetic-alt.localhost', 'synthetic-alt', 'PA', 'Pennsylvania Benefits Network (Development)'],
  ]) {
    for (const path of ['/api/session?agencyId=untrusted', '/api/person/session']) {
      const response = await app.call(path, { headers: { host } });
      assert.equal(response.status, 200);
      assert.equal(response.json.agencyId, agencyId);
      assert.equal(response.json.agencyName, agencyName);
      assert.equal(response.json.stateCode, stateCode);
      assert.equal(response.json.environment, 'synthetic');
      assert.match(agencyDemoNotice(response.json), /Development site: use test information only/);
      assert.doesNotMatch(agencyDemoNotice(response.json), /shared preview/i);
    }
  }
});

test('development notice identifies jurisdiction context without trusting arbitrary state markup', () => {
  assert.match(agencyDemoNotice({ environment: 'synthetic', stateCode: 'MD' }), /MD jurisdiction.*Development site: use test information only/);
  assert.match(agencyDemoNotice({ environment: 'synthetic', stateCode: 'PA' }), /PA jurisdiction/);
  assert.match(agencyDemoNotice({ environment: 'synthetic', stateCode: '<img>' }), /US jurisdiction/);
  assert.equal(agencyDemoNotice({ environment: 'live', stateCode: 'MD' }), '');
  assert.equal(agencyDemoNotice(null), '');
});

test('runtime refuses unconfigured agencies, duplicate hostnames, and live profiles', () => {
  assert.throws(
    () => createAgencyRuntime({ profiles, runtime: { ...runtime, defaultAgencyId: 'unknown-agency' } }),
    { code: 'invalid_agency_runtime' },
  );
  const duplicateHost = {
    ...runtime,
    agencies: runtime.agencies.map((agency, index) => index === 1 ? { ...agency, hostnames: ['maryland-demo.localhost'] } : agency),
  };
  assert.throws(() => createAgencyRuntime({ profiles, runtime: duplicateHost }), /assigned to more than one agency/);

  const liveProfiles = profiles.map((profile, index) => index === 0
    ? { ...profile, environment: 'live', stateCode: 'CA' }
    : profile);
  assert.throws(() => createAgencyRuntime({ profiles: liveProfiles, runtime }), /Live profiles cannot be enabled/);
});

test('runtime requires an agency-specific unique number before enabling inbound SMS', () => {
  const missingNumber = {
    ...runtime,
    agencies: runtime.agencies.map((agency, index) => index === 0 ? { ...agency, inboundSmsEnabled: true } : agency),
  };
  assert.throws(() => createAgencyRuntime({ profiles, runtime: missingNumber }), { code: 'invalid_agency_runtime' });

  const duplicateNumber = {
    ...runtime,
    agencies: runtime.agencies.map((agency, index) => ({
      ...agency,
      inboundPhoneNumbers: ['+15551230001'],
      inboundSmsEnabled: index === 0,
    })),
  };
  assert.throws(() => createAgencyRuntime({ profiles, runtime: duplicateNumber }), { code: 'invalid_agency_runtime' });

  const repeatedNumber = {
    ...runtime,
    agencies: runtime.agencies.map((agency, index) => index === 0
      ? { ...agency, inboundPhoneNumbers: ['+15551230001', '+15551230001'] }
      : agency),
  };
  assert.throws(() => createAgencyRuntime({ profiles, runtime: repeatedNumber }), { code: 'invalid_agency_runtime' });
});
