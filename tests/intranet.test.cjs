'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { intranetFixture } = require('./draft-fixture.cjs');
const { createIntranet } = require('../server/intranet.cjs');

test('serve only listed LAN materials, same origin drafts and a nonclinical health check', async t => {
  const f = intranetFixture();
  const { server } = createIntranet(f);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    f.cleanup();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (url, options) => fetch(base + url, options);
  assert.deepEqual(await (await get('/healthz')).json(), { status: 'ok', cases: 2, reports: 2 });
  assert.match(await (await get('/?case=case91')).text(), /assets\/loader\.js/);
  const report = await get('/cases/case91/SRC-01.html');
  assert.match(report.headers.get('content-security-policy'), /^sandbox/);
  assert.match(report.headers.get('cache-control'), /no-store/);
  assert.match(await report.text(), /仅限测试的原文/);
  for (const url of ['/start.sh', '/server/drafts.cjs', '/data/drafts/case91.json', '/%2e%2e%2findex.html',
    '/cases/case92/', '/metadata/case93.json', '/assets/', '/.env']) assert.equal((await get(url)).status, 404);
  const api = '/api/annotation-drafts/case91';
  assert.equal((await get(api)).status, 403);
  const headers = { 'X-Annotation-Draft': '1' };
  assert.equal((await get(api, { method: 'PUT', headers: { ...headers, Origin: 'http://unrelated.invalid' } })).status, 403);
  const row = await (await get(api, { headers })).json();
  assert.equal(row.revision, 0);
  assert.equal(row.draft, null);
  assert.deepEqual(fs.readdirSync(f.directory), []);
});

test('do not start a LAN editor with broken materials or a publicly located store', t => {
  const f = intranetFixture();
  t.after(f.cleanup);
  assert.throws(() => createIntranet({ ...f, directory: f.root }), /outside/);
  fs.appendFileSync(path.join(f.root, 'cases', 'case91', 'SRC-01.html'), 'x');
  assert.throws(() => createIntranet(f), /原文校验失败/);
  fs.unlinkSync(path.join(f.root, 'assets', 'loader.js'));
  assert.throws(() => createIntranet(f), /ENOENT/);
});
