export function registerQcReleaseRoutes({ route, adminRoute, releases, readJson }) {
  const work = '/api/eligibility-qc-releases';
  const admin = '/api/admin/eligibility-qc-connection';
  const ok = (body) => ({ status: 200, body });
  route('GET', work, (_match, _request, user) => ok(releases.operatorView(user)));
  route('POST', `${work}/status`, async (_match, request, user) => {
    releases.operatorView(user);
    return ok(await releases.status((await readJson(request))?.reference, user));
  });
  route('POST', work, async (_match, request, user) => {
    releases.operatorView(user);
    const body = await releases.link(await readJson(request), user);
    return { status: body.imported ? 201 : 200, body };
  });
  adminRoute('GET', admin, (_match, _request, user) => ok(releases.adminView(user)));
  adminRoute('PUT', admin, async (_match, request, user) => ok(releases.saveSettings(await readJson(request), user)));
  adminRoute('PUT', `${admin}/access`, async (_match, request, user) => ok(releases.changeAccess(await readJson(request), user)));
}
