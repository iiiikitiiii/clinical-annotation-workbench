'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { fixture } = require('./draft-fixture.cjs');
const { createDraftHandler } = require('../server/drafts.cjs');

function judgment(id, category) {
  return { id, category, text: '', facts: [], gaps: [], certainty: '', reason: '' };
}

async function setup(t) {
  const f = await fixture();
  t.after(f.dispose);
  const { material_hash } = await (await f.api('case91')).json();
  const write = (text, base_revision = 0) => ({
    case_id: 'case91', request_id: randomUUID(), material_hash, base_revision,
    draft: { version: 5, facts: [{ id: 'F001', text }],
      annotations: { cancer: '乳腺癌', scenario: '初诊评估',
        judgments: ['目前诊断', '前序治疗', '下一治疗阶段'].map((category, i) =>
          ({ ...judgment('J00' + (i + 1), category), fixed: true })),
        missingInformation: [], paths: [], treatmentStages: [], existingIssues: [],
        plans: [], negativeRubrics: [], checklist: [] },
      review: { drafts: [], beforeDeletion: [], newId: null, reportId: '', section: null },
      pathwayId: '', autoPathId: '', counters: { judgment: 3, missing: 0, issue: 0, plan: 0, path: 0, rubric: 0,
        gaps: [], stages: [], relations: [] },
      templates: [], rubrics: [], picker: null, gap: null, node: null, relation: null },
  });
  return { ...f, write };
}

test('固定三项不可换位或改类，自定义结论可调序和跳号，旧格式不得覆盖已保存草稿', async t => {
  const { api, write, directory } = await setup(t);
  const first = write('synthetic');
  const { judgments } = first.draft.annotations;
  judgments.push(judgment('J007', '预后'), judgment('J004', ''));
  judgments[3].gaps.push({ id: 'J007-G2', item: '合成问题', accept: '合成条件' });
  first.draft.counters.judgment = 7;
  first.draft.counters.gaps = [['J007', 2]];
  assert.equal((await api('case91', first)).status, 200);
  const file = path.join(directory, 'case91.json');
  const bytes = fs.readFileSync(file);
  for (const change of [
    ...[1, 2, 3, 4, 6].map(version => d => { d.version = version; }),
    d => { d.annotations.judgments.shift(); },
    d => { d.annotations.judgments.reverse(); },
    d => { d.annotations.judgments[0].category = '预后'; },
    d => { delete d.annotations.judgments[1].fixed; },
    d => { d.annotations.judgments[2].id = 'J008'; },
    d => { d.annotations.judgments[3].fixed = true; },
    d => { d.annotations.judgments[4].category = '分期'; },
    d => { d.annotations.judgments[4].category = '目前诊断'; },
    d => { d.annotations.judgments[4].id = 'J0004'; },
    d => { d.annotations.judgments[4].id = 'J007'; },
    d => { d.annotations.judgments[3].gaps[0].id = 'J004-G1'; },
    d => { d.counters.judgment = 6; },
    d => { d.counters.gaps[0][1] = 1; },
    d => { delete d.annotations.existingIssues; },
    d => { delete d.counters.issue; },
    d => { delete d.annotations.treatmentStages; },
    d => { d.annotations.relations = []; },
  ]) {
    const invalid = structuredClone(first);
    invalid.base_revision = 1;
    invalid.request_id = randomUUID();
    change(invalid.draft);
    assert.equal((await api('case91', invalid)).status, 422);
  }
  assert.equal((await api('case91', write('recycled', 1))).status, 422);
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.deepEqual((await (await api('case91')).json()).draft, first.draft);
});

test('拒绝已移除的病理值、推荐顺位、待补充事项字段和缺少位置的方案关系', async t => {
  const { api, write } = await setup(t);
  const request = write('synthetic');
  const { annotations: a, counters } = request.draft;
  a.judgments[0].clinicalByCancer = { '乳腺癌': {
    stage: [{ type: '待确认', t: '待确认', n: '待确认', m: '待确认', group: '待确认' }],
    subtype: [{ site: '待确认', molecular: '待确认', pathology: '浸润性癌（非特殊型）' }],
    included: { subtype: true }, annotated: { stage: [[]], subtype: [['pathology']] },
  } };
  a.missingInformation.push({ id: 'M001', item: '合成事项', insufficiency: '', decisionImpact: '' });
  counters.missing = 1;
  counters.plan = 2;
  a.plans = [{ id: 'P001', tier: '1A', basedOn: ['J001'] }, { id: 'P002', tier: '' }];
  a.paths.push({ id: 'PT001', stages: [{ id: 'S1', plans: ['P001', 'P002'], basedOn: ['J002'] }],
    relations: [{ id: 'RL1', type: 'alternative', stage_id: 'S1', plan_ids: ['P001', 'P002'] }] });
  a.treatmentStages.push({ id: 'PH1', name: '', tasks: [{ pid: 'PT001', sid: 'S1' }] });
  for (const change of [
    d => { d.annotations.judgments[0].clinicalByCancer['乳腺癌'].subtype[0].pathology = '浸润性导管癌'; },
    d => { delete d.annotations.judgments[0].clinicalByCancer['乳腺癌'].annotated; },
    d => { d.annotations.plans[0].tier = '条件首选'; },
    d => { d.annotations.plans[0].basedOn = ['J004']; },
    d => { d.annotations.plans[0].details = { 术式: '合成测试' }; },
    d => { d.annotations.plans[0].drugs = [{ '剂量/方案': '合成用量' }]; },
    d => { d.annotations.plans[0].guide = '旧出处'; },
    d => { d.annotations.paths[0].stages[0].basedOn = ['J005']; },
    d => { d.annotations.paths[0].stages[0].ref = 'J002'; },
    d => { d.annotations.paths[0].stages[0].planUses = { P001: { basedOn: ['J008'] } }; },
    d => { d.annotations.paths[0].stages[0].planUses = { P001: { tier: '首选' } }; },
    ...['accept', 'reason', 'category', 'status', 'facts'].map(key => d => { d.annotations.missingInformation[0][key] = ''; }),
    d => { delete d.annotations.paths[0].relations[0].stage_id; },
    d => { Object.assign(d.annotations.paths[0].relations[0], { from: 'P001', to: 'P002' }); },
    d => { d.annotations.paths[0].relations[0].plan_ids = ['P001', 'P001']; },
    d => { d.annotations.paths[0].relations[0].stage_id = 'S2'; },
    d => { d.annotations.paths[0].network = { nodes: [{ id: 'N1', stage: 'S1', edges: [{ type: '前置依赖' }] }] }; },
    d => { d.annotations.paths[0].network = { nodes: [{ id: 'N1', stage: 'S1', type: '方案组', edges: [] }] }; },
    d => { d.annotations.paths[0].network = { nodes: [{ id: 'N1', stage: 'S1', edges: [{ type: '引用已有条件分支' }] }] }; },
    d => { d.relation = { editor: { pid: 'PT001', sid: 'S1' }, draft: { type: 'alternative' } }; },
  ]) {
    const invalid = structuredClone(request);
    change(invalid.draft);
    assert.equal((await api('case91', invalid)).status, 422);
  }
  assert.equal((await api('case91', request)).status, 200);
});

test('existing issue drafts reject broken links and protect issued IDs', async t => {
  const { api, write } = await setup(t);
  assert.equal((await api('case91', write('original'))).status, 200);
  const next = write('original', 1);
  const draft = next.draft;
  draft.counters.issue = 1;
  draft.counters.plan = 1;
  draft.annotations.plans.push({ id: 'P001' });
  const issue = { id: 'C001', problem: '记录甲', action: '处置甲', management: '随访甲', planIds: ['P001'] };
  draft.annotations.existingIssues = [issue];
  for (const invalid of [
    { ...issue, planIds: ['P002'] }, { ...issue, planIds: ['P001', 'P001'] },
    { ...issue, id: 'C002' }, { ...issue, management: false }, { ...issue, extra: 'x' },
  ]) {
    draft.annotations.existingIssues = [invalid];
    assert.equal((await api('case91', next)).status, 422);
  }
  draft.annotations.existingIssues = [issue];
  assert.equal((await api('case91', next)).status, 200);
  assert.equal((await api('case91', next)).status, 200);
  assert.equal((await api('case91', write('stale', 1))).status, 409);
  assert.equal((await api('case91', write('older client', 2))).status, 422);
  const saved = await (await api('case91')).json();
  assert.equal(saved.revision, 2);
  assert.deepEqual(saved.draft, draft);
});

test('treatment task drafts preserve per-use fields and reject misplaced edits', async t => {
  const { api, write } = await setup(t);
  const body = write('original');
  const { draft } = body;
  draft.counters.plan = 2;
  draft.annotations.plans = [{ id: 'P001' }, { id: 'P002' }];
  const stage = { id: 'S1', plans: ['P001'], planUses: { P002: { tier: '1A' } } };
  draft.annotations.paths = [{ id: 'PT001', stages: [stage], relations: [] }];
  draft.annotations.treatmentStages = [{ id: 'PH1', name: '', tasks: [{ pid: 'PT001', sid: 'S1' }] }];
  assert.equal((await api('case91', body)).status, 422);
  stage.planUses = { P001: { text: '不应修改共享属性' } };
  assert.equal((await api('case91', body)).status, 422);
  stage.planUses = { P001: { adjustment: '仅在第一阶段调整' } };
  assert.equal((await api('case91', body)).status, 200);
  assert.deepEqual((await (await api('case91')).json()).draft, draft);
});

test('共享草稿保存阶段和任务顺序，拒绝重复、遗漏、无效位置及旧客户端降级', async t => {
  const { api, write } = await setup(t);
  const body = write('synthetic');
  const { draft } = body;
  draft.annotations.paths = ['PT001', 'PT002'].map(id => ({
    id, stages: [{ id: 'S1', plans: [] }], relations: [],
  }));
  const older = write('old client', 1);
  older.draft.version = 4;
  const tasks = [{ pid: 'PT002', sid: 'S1' }, { pid: 'PT001', sid: 'S1' }];
  const stage = { id: 'PH1', name: '第一阶段', tasks };
  const separate = tasks.map((task, i) => ({ ...stage, id: 'PH' + (i + 1), tasks: [task], order: 7 }));
  for (const invalid of [
    [], [stage], [{ ...stage, tasks: [] }], [separate[0]],
    [separate[0], { ...separate[1], tasks: [tasks[0]] }],
    [separate[0], { ...separate[1], tasks: [{ pid: 'P3', sid: 'S1' }] }],
    [separate[0], { ...separate[1], id: 'PH1' }],
    [separate[0], { ...separate[1], id: 'bad-id' }], [separate[0], { ...separate[1], name: false }],
    ...[0, -1, 1.5, '2', null, Number.MAX_SAFE_INTEGER + 1].map(order => [separate[0], { ...separate[1], order }]),
  ]) {
    draft.annotations.treatmentStages = invalid;
    assert.equal((await api('case91', body)).status, 422);
  }
  draft.annotations.treatmentStages = separate;
  assert.equal((await api('case91', body)).status, 200);
  assert.equal((await api('case91', older)).status, 422);
  assert.deepEqual((await (await api('case91')).json()).draft, draft);
});

test('an empty read does not create a draft, concurrent writers cannot overwrite each other', async t => {
  const { api, directory, write } = await setup(t);
  assert.equal(fs.existsSync(directory), false);
  const requests = [write('A'), write('B')];
  const responses = await Promise.all(requests.map(r => api('case91', r)));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const winner = responses.findIndex(r => r.status === 200);
  const saved = await responses[winner].json();
  assert.equal(saved.revision, 1);
  assert.equal(saved.request_id, requests[winner].request_id);
  const conflict = await responses[1 - winner].json();
  assert.equal(conflict.error, 'revision_conflict');
  assert.equal(conflict.draft, undefined);
  assert.deepEqual(await (await api('case91', requests[winner])).json(), saved);
  assert.equal((await api('case91', { ...write('C'), request_id: saved.request_id })).status, 409);
  const head = await api('case91', null, { method: 'HEAD' });
  assert.equal(head.headers.get('x-annotation-revision'), '1');
  assert.equal(await head.text(), '');
  const stored = await api('case91');
  assert.match(stored.headers.get('cache-control'), /no-store/);
  assert.deepEqual((await stored.json()).draft, requests[winner].draft);
  assert.equal((await (await api('case92')).json()).revision, 0);
  const next = await (await api('case91', write('C', 1))).json();
  assert.equal(next.revision, 2);
  assert.equal((await api('case91', requests[winner])).status, 409);
  assert.deepEqual(fs.readdirSync(directory), ['case91.json']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'case91.json'))).draft.facts[0].text, 'C');
});

test('rejects unknown, cross-origin, wrong case, malformed and oversized requests before writing', async t => {
  const { api, root, directory, headers, write } = await setup(t);
  assert.throws(() => createDraftHandler({ root, directory: path.join(root, 'private') }), /outside/);
  assert.equal((await api('case99')).status, 404);
  assert.equal((await api('case91', null, { headers: {} })).status, 403);
  assert.equal((await api('case91', write('test'), { headers: { ...headers, Origin: 'https://example.invalid' } })).status, 403);
  assert.equal((await api('case91', write('test'), { headers: { ...headers, 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await api('case91', null, { method: 'DELETE' })).status, 405);
  assert.equal((await api('case92', write('test'))).status, 409);
  assert.equal((await api('case91', { ...write('test'), material_hash: '0'.repeat(64) })).status, 409);
  assert.equal((await api('case91', { ...write('test'), base_revision: -1 })).status, 422);
  const invalid = write('test');
  const incomplete = write('test');
  incomplete.draft.facts = [];
  assert.equal((await api('case91', incomplete)).status, 422);
  invalid.draft.facts[0].id = "F001' onclick='test";
  assert.equal((await api('case91', invalid)).status, 422);
  const report = write('test');
  report.draft.facts[0].html = 'forbidden';
  assert.equal((await api('case91', report)).status, 422);
  assert.equal((await api('case91', write('a'.repeat(1024 * 1024)))).status, 413);
  assert.equal(fs.existsSync(directory), false);
});

test('changed source metadata and unreadable storage never reset a shared draft', async t => {
  const { root, directory, api, write } = await setup(t);
  assert.equal((await api('case91', write('original'))).status, 200);
  const file = path.join(directory, 'case91.json');
  const bytes = fs.readFileSync(file);
  fs.appendFileSync(path.join(root, 'metadata', 'case91.json'), '\n');
  assert.equal((await api('case91')).status, 409);
  assert.equal((await api('case91', write('changed', 1))).status, 409);
  assert.deepEqual(fs.readFileSync(file), bytes);
  fs.writeFileSync(file, '{');
  assert.equal((await api('case91')).status, 500);
  assert.equal((await api('case91', write('reset'))).status, 500);
  assert.equal(fs.readFileSync(file, 'utf8'), '{');
});
