'use strict';

const fs = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { createDraftHandler, PREFIX } = require('../server/drafts.cjs');

// A private synthetic catalog and store per test. Nothing is read from data/.
function syntheticCases() {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'annotation-drafts-test-'));
  const root = path.join(dir, 'web');
  const directory = path.join(dir, 'state');
  const records = ['case91', 'case92'].map(id => ({ id, source: id, example: false, count: 1 }));
  fs.mkdirSync(path.join(root, 'metadata'), { recursive: true });
  fs.writeFileSync(path.join(root, 'catalog.json'), JSON.stringify(records));
  for (const { id } of records) {
    const html = '<!DOCTYPE html><html><body>仅限测试的原文 ' + id + '</body></html>';
    const metadata = { id, cancer: '乳腺癌', scenario: '初诊评估',
      reports: [{ id: 'SRC-01', title: '合成报告', sha256: createHash('sha256').update(html).digest('hex') }],
      extractedFacts: [{ id: 'F001', type: '病理', text: '测试事实 ' + id, verbatim: '仅限测试的原文',
        status: 'confirmed', report_usage: 'explicit', reportId: 'SRC-01' }] };
    fs.mkdirSync(path.join(root, 'cases', id), { recursive: true });
    fs.writeFileSync(path.join(root, 'cases', id, 'SRC-01.html'), html);
    fs.writeFileSync(path.join(root, 'metadata', id + '.json'), JSON.stringify(metadata));
  }
  function cleanup() {
    if (path.dirname(dir) === tmpdir() && path.basename(dir).startsWith('annotation-drafts-test-')) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return { root, directory, cleanup };
}

// Use only built application files with the isolated source reports above.
function intranetFixture() {
  const store = syntheticCases();
  const project = path.resolve(__dirname, '..');
  fs.copyFileSync(path.join(project, '标注工作台.html'), path.join(store.root, 'index.html'));
  fs.mkdirSync(path.join(store.root, 'assets'));
  for (const file of ['loader.js', 'editors.js', 'pathway.js', 'workbench.css', 'workbench.js']) {
    fs.copyFileSync(path.join(project, 'assets', file), path.join(store.root, 'assets', file));
  }
  return store;
}

async function fixture() {
  const { root, directory, cleanup } = syntheticCases();
  const server = http.createServer(createDraftHandler({ root, directory }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const headers = { 'X-Annotation-Draft': '1', 'Content-Type': 'application/json', Origin: origin };
  const api = (id, data, options = {}) => fetch(origin + PREFIX + id, {
    method: data ? 'PUT' : 'GET', body: data && JSON.stringify(data), headers, ...options,
  });
  async function dispose() {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeIdleConnections();
    });
    cleanup();
  }
  return { root, directory, origin, headers, api, dispose };
}

module.exports = { fixture, syntheticCases, intranetFixture };
