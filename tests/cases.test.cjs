const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join, resolve } = require('node:path');
const { attachExtractions, compileCases, prepareCases, readReport } = require('../scripts/cases.mjs');
const { attachClinicalDrafts, clinicalInput, validateClinicalDraft } = require('../scripts/clinical.mjs');
const { generateClinicalDraft } = require('../scripts/generate-clinical.mjs');
const codes = require('../references/clinical-codes.cjs');

test('clinical suggestions are bound to the report and facts, with model requests mocked', async t => {
  const { root, add } = source(t, 'case08');
  add('A.html');
  const library = compileCases(root);
  const details = library[0].details;
  details.cancer = '乳腺癌';
  details.extractedFacts = [{ id: 'F001', text: '合成事实', verbatim: '不会发送的原文', status: 'confirmed' }];
  const stageRow = { ...codes.blank('stage'), type: 'cTNM', t: 'T2' };
  const draft = { stage: { rows: [stageRow], factIds: ['F001'] }, subtype: { rows: [codes.blank('subtype')], factIds: [] } };
  const config = { CLINICAL_MODEL_URL: 'http://127.0.0.1/v1/chat/completions', CLINICAL_MODEL: 'test' };
  let sent;
  const row = await generateClinicalDraft(details, config, async (_url, params) => {
    sent = JSON.parse(JSON.parse(params.body).messages[1].content);
    return Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] });
  });
  assert.deepEqual(sent, { cancer: details.cancer, facts: [{ id: 'F001', text: '合成事实', status: 'confirmed' }] });
  const folder = join(root, 'clinical');
  mkdirSync(folder);
  writeFileSync(join(folder, 'case08.json'), JSON.stringify(row));
  attachClinicalDrafts(library, folder);
  assert.deepEqual(details.clinicalDraft, { cancer: details.cancer, ...draft });
  for (const stage of [{ value: '自由文本', factIds: ['F001'] }, { rows: [stageRow], factIds: ['F002'] },
    { rows: [stageRow], factIds: ['F001', 'F001'] }, { ...draft.stage, diagnosis: 'test' },
    { rows: [stageRow], factIds: [] }, { rows: [], factIds: [] }, { ...draft.stage, rows: [{ t: 'T2' }] },
    { ...draft.stage, rows: [stageRow, { ...stageRow, group: 'Ⅱ至Ⅲ期' }] }]) {
    assert.throws(() => validateClinicalDraft({ ...draft, stage }, clinicalInput(details), details.id), /来源无效/);
  }
  for (const value of [{ molecular: '医生补充' }, { pathology: '未知病理描述' }, { site: 'test' }]) {
    const subtype = { rows: [{ ...codes.blank('subtype'), ...value }], factIds: ['F001'] };
    assert.throws(() => validateClinicalDraft({ ...draft, subtype }, clinicalInput(details), details.id), /来源无效/);
  }
  await assert.rejects(generateClinicalDraft(details, config, async () => Response.json({})), /返回格式异常/);
  details.extractedFacts[0].text = '修订后事实';
  assert.throws(() => attachClinicalDrafts(library, folder), /重新核对/);
  details.extractedFacts[0].text = '合成事实';
  details.reports[0].sha256 = 'changed';
  assert.throws(() => attachClinicalDrafts(library, folder), /重新核对/);
});

test('pending, explicitly unknown and multiple specimens stay distinct in labels and selectors', () => {
  const stage = { ...codes.blank('stage'), type: 'pTNM', t: 'T1b', n: 'N0(sn)' };
  assert.equal(codes.format('stage', [stage]), 'pT1bN0(sn)');
  assert.equal(codes.format('stage', [{ ...stage, m: 'MX' }]), 'pT1bN0(sn)MX');
  assert.equal(codes.format('stage', [codes.blank('stage')]), '待确认');
  for (const cancer of ['乳腺癌', '胃癌', '肺癌', '肝癌', '宫颈癌']) {
    for (const [key, fields] of Object.entries(codes.options(cancer))) {
      assert.ok(codes.validRows([codes.blank(key)], fields));
      for (const list of Object.values(fields)) assert.equal(new Set(list).size, list.length);
    }
  }
  assert.throws(() => codes.options(''), /请选择/);
  const row = { site: '原发灶', molecular: '三阴性', pathology: '浸润性癌（非特殊型）' };
  assert.equal(codes.validRows([row], codes.options('乳腺癌').subtype), true);
  assert.equal(codes.validRows([{ ...row, laterality: '左侧' }], codes.options('乳腺癌').subtype), false);
  assert.equal(codes.validRows([row], codes.options('胃癌').subtype), false);
  assert.match(codes.format('subtype', [row, { ...row, site: '转移灶' }]), /原发灶.*转移灶/);
  assert.match(codes.format('subtype', [{ ...row, site: '转移灶' }]), /^转移灶/);
});

test('clinical suggestions reject removed pathology values without silently rewriting a specimen', () => {
  const draft = {
    stage: { rows: [codes.blank('stage')], factIds: [] },
    subtype: { rows: [
      { site: '原发灶', pathology: '浸润性导管癌', molecular: '三阴性' },
      { site: '转移灶', pathology: '浸润性小叶癌', molecular: '待确认' },
    ], factIds: ['F001'] },
  };
  const input = { cancer: '乳腺癌', facts: [{ id: 'F001' }] };
  assert.throws(() => validateClinicalDraft(draft, input, 'case99'), /预填内容或来源无效/);
  assert.equal(draft.subtype.rows[0].pathology, '浸润性导管癌');
  draft.subtype.rows[0].pathology = '浸润性癌（非特殊型）';
  assert.equal(validateClinicalDraft(draft, input, 'case99'), draft);
  draft.subtype.rows[1].pathology = '浸润性导管癌';
  assert.throws(() => validateClinicalDraft(draft, input, 'case99'), /预填内容或来源无效/);
});

function source(t, code) {
  const root = mkdtempSync(join(tmpdir(), 'annotation-case-test-'));
  t.after(() => {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(join(root, code));
  return { root, add(name, body = '<table><tr><td>合成原文</td></tr></table>') {
    writeFileSync(join(root, code, name), body);
  } };
}

test('an explicit materials-only build needs no simulation and publishes only supplied cases', t => {
  const { root } = source(t, 'data');
  const folder = join(root, 'data', '101-html', 'case91');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'report.html'), '<p>synthetic</p>');
  writeFileSync(join(root, '标注工作台.html'), '<head></head><!-- offline-data -->');
  prepareCases(root, { includeSimulation: false });
  const rows = JSON.parse(readFileSync(join(root, 'data', 'web', 'catalog.json'), 'utf8'));
  assert.deepEqual(rows.map(row => row.id), ['case91']);
  assert.doesNotMatch(readFileSync(join(root, 'data', 'offline.html'), 'utf8'), /sim-bc01/);
  assert.equal(existsSync(join(root, 'data', 'AI标注示例.html')), false);
});

test('HTML-only input rejects renamed text, malformed UTF-8, JS, JSON, subfolders and empty reports', t => {
  for (const name of ['info.txt', 'test.htm', 'seed.json', 'paper.html.js', 'case.js', '../x.html']) {
    assert.throws(() => readReport(name, Buffer.from('<p>synthetic</p>')));
  }
  for (const body of ['', 'content', '{"text":"<p>demo</p>"}', '<html><body></body></html>', '<script>const s="<p>unsafe</p>"</script>',
    '<style>p{margin:0}</style>', '<!--<div>empty</div>-->', Buffer.from([0xff, 0xfe])]) {
    assert.throws(() => readReport('report.html', Buffer.from(body)));
  }
  const { root, add } = source(t, 'case03');
  assert.throws(() => compileCases(root));
  add('ok.HTML');
  assert.equal(compileCases(root)[0].entry.count, 1);
  mkdirSync(join(root, 'case03', 'nested'));
  assert.throws(() => compileCases(root), /嵌套/);
});

test('every original HTML is retained byte-for-byte and invalid or missing dates are last', t => {
  const { root, add } = source(t, 'case17');
  const body = '\ufeff<!DOCTYPE html>\r\n<html><body><p>合成病例</p></body></html>';
  add('unknown.html'); add('2026-02-31-invalid.html');
  add('2026-01-02-visit.html'); add('2025-03-07-test.html', body);
  const [c] = compileCases(root);
  assert.equal(c.entry.id, 'case17');
  assert.equal(c.details.seed, undefined);
  assert.deepEqual(c.details.reports.map(r => r.date), ['2025-03-07', '2026-01-02', '', '']);
  assert.deepEqual(c.docs[0].bytes, Buffer.from(body));
  add('bad.json', '{}');
  assert.throws(() => compileCases(root), /只接受/);
});

test('case30 is the only example and its original report identifiers survive date sorting', t => {
  const { root, add } = source(t, 'case30');
  add('2026-01-02-A.html'); add('2026-01-01-B.html');
  const example = { id: '02-30', facts: [{ id: 'F001', reportId: 'SRC-01' }],
    sources: [{ title: '2026-01-02-A', id: 'SRC-01' }, { title: '2026-01-01-B', id: 'SRC-02' }] };
  const [item] = compileCases(root, example);
  assert.equal(item.entry.example, true);
  assert.equal(item.entry.id, '02-30');
  assert.equal(item.entry.source, 'case30');
  assert.equal(item.details.reports[0].title, example.sources[0].title);
  assert.throws(() => compileCases(root, { ...example, facts: [{ reportId: 'SRC-99' }] }), /不存在/);
  assert.throws(() => compileCases(root, { ...example, reports: [] }), /原文/);
  add('new.html');
  assert.throws(() => compileCases(root, example), /不一致/);
});

test('pre-extraction requires the complete ordered HTML snapshot and cannot pre-confirm a fact', t => {
  const { root, add } = source(t, 'case03');
  add('A.html'); add('B.html', '<p>合成补充页</p>');
  const library = compileCases(root);
  const { details } = library[0];
  const folder = join(root, 'extractions');
  mkdirSync(folder);
  attachExtractions(library, folder);
  assert.equal(details.extractedFacts, undefined);
  const sources = details.reports.map(({ id, sha256 }) => ({ id, sha256 }));
  const fact = { id: 'F001', type: '评估', text: '合成陈述', verbatim: '合成原文',
    status: 'confirmed', reportId: 'SRC-01', report_usage: 'analysis_only' };
  const write = (patch, name = 'case03.json') => writeFileSync(join(folder, name),
    JSON.stringify({ id: 'case03', sources, facts: [fact], ...patch }));
  for (const patch of [
    { id: 'case04' }, { sources: sources.slice(0, 1) }, { sources: [...sources].reverse() },
    { sources: [sources[0], { ...sources[1], sha256: 'changed' }] },
    { facts: [] }, { annotations: {} }, { facts: [fact, fact] }, { cancer: null }, { cancer: ' ' },
    { scenario: '术后辅助' }, { cancer: '乳腺癌', scenario: '' }, { cancer: '乳腺癌', scenario: '无此场景' },
    { cancer: '胃癌', scenario: '术后辅助' }, { cancer: '乳腺癌', scenario: null },
    ...[{ action: 'confirmed' }, { verbatim: ' ' }, { status: 'other' }, { reportId: 'SRC-03' },
      { report_usage: 'other' }].map(fields => ({ facts: [{ ...fact, ...fields }] })),
  ]) {
    write(patch);
    assert.throws(() => attachExtractions(library, folder), /预抽/);
  }
  write({});
  attachExtractions(library, folder);
  assert.equal(details.cancer, undefined);
  write({ cancer: '乳腺癌' });
  attachExtractions(library, folder);
  assert.equal(details.cancer, '乳腺癌');
  assert.equal(details.scenario, undefined);
  write({ cancer: '乳腺癌', scenario: '术后辅助' });
  attachExtractions(library, folder);
  assert.equal(details.scenario, '术后辅助');
  assert.deepEqual(details.extractedFacts, [fact]);
  assert.equal(details.seed, undefined);
  write({ id: 'case30' }, 'case30.json');
  assert.throws(() => attachExtractions(library, folder), /正式病例/);
});
