const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const sources = JSON.parse(read('src/engine/files.json'));
const { validDraft } = require('../server/drafts.cjs');

// Exercise the actual editors and export functions without loading case materials or mounting the UI.
function workbench(annotations = {}) {
  const ctx = vm.createContext({
    structuredClone,
    window: { addEventListener() {} },
    document: {
      querySelector: () => null, querySelectorAll: () => [],
      getElementById: id => id === 'case-id' ? { textContent: 'test' } : null
    },
    workbenchCase: {
      id: 'test', example: false,
      facts: [{ id: 'F001', text: 'test', report_usage: 'explicit' }],
      annotations: {
        judgments: [], paths: [], checklist: [],
        negativeRubrics: [{ id: 'N001', refs: [], penalty: 1 }],
        missingInformation: [{ id: 'M001', item: 'source', insufficiency: '', decisionImpact: '' }],
        plans: ['P001', 'P002', 'P003'].map(id => ({ id, text: id, facts: [], basedOn: [], plan_type: '药物治疗', details: { '药物治疗': {} }, drugs: [] })),
        pathway: {
          id: 'P', name: 'test', stageLinks: [], relations: [],
          stages: [{ id: 'A', plans: ['P001', 'P002'] }, { id: 'B', plans: ['P003'] }],
          network: { entry: '', seq: 0, nodes: [] }
        },
        ...annotations
      }
    }
  });
  for (const file of sources) vm.runInContext(read(file), ctx, { filename: file });
  vm.runInContext('render=()=>{};toast=()=>{};netRefresh=()=>{};', ctx);
  const snapshot = () => JSON.parse(JSON.stringify(ctx.caseAnnotations()));
  const input = () => JSON.parse(JSON.stringify(ctx.rubricInput(snapshot())));
  return { ctx, snapshot, input, route: vm.runInContext('state.pathway', ctx) };
}

const key = ['P', 'A', 'M001'];
const emptyPath = () => ({ stages: [], network: { entry: '', seq: 0, nodes: [] } });

test('方案标题核对全部出处，第一条未命名时仍识别第二条', () => {
  const { ctx } = workbench();
  const plan = { evidence: 'A', basis: { type: 'research', name: '' } };
  assert.match(ctx.planSummaryMeta(plan), /证据出处待核对/);
  plan.additionalBases = [{ basis: { type: 'guideline', name: '合成指南' } }];
  assert.match(ctx.planSummaryMeta(plan), /证据 A/);
});

test('shared drafts restore factual edits, pending branches, templates and ID sequences independently of export', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  const editor = ctx.window.annotationEditor;
  editor.review.drafts.set('F001', { text: '尚未确认' });
  editor.review.beforeDeletion.set('F001', 'corrected');
  const template = editor.cfg().templates[0];
  ctx.createTemplatePlan(template);
  ctx.createTemplatePlan(template);
  ctx.delP(4);
  ctx.linkStageGap('P', 'A', 'M001', 'test');
  editor.attachStagePlan('P', 'A', { template }, 'gap:M001:B1');
  const draft = JSON.parse(ctx.captureDraft());
  assert.equal(validDraft(draft), true);
  assert.equal(draft.gap.queue.length, 1);
  const copy = workbench();
  copy.ctx.restoreDraft(draft);
  const restored = copy.ctx.window.annotationEditor;
  assert.deepEqual(copy.snapshot(), snapshot());
  assert.equal(copy.ctx.captureDraft(), ctx.captureDraft());
  assert.equal(restored.review.drafts.get('F001').text, '尚未确认');
  assert.equal(restored.review.beforeDeletion.get('F001'), 'corrected');
  assert.equal(restored.state.pathway, restored.state.paths[0]);
  assert.equal(copy.ctx.planSafetyReference(restored.state.plans.at(-1)), template.checks.ref);
  assert.equal(copy.ctx.hasBranchDraftChanges(), true);
  copy.ctx.closeGapBranch();
  assert.deepEqual(copy.snapshot().paths[0].stages[0].decisions[0].branches[0].plan_ids, ['P006']);
  assert.equal(copy.snapshot().plans.length, 5);
  assert.equal(validDraft(JSON.parse(copy.ctx.captureDraft())), true);
});

test('shared drafts keep unconfirmed network decisions separate, then allow exactly one template creation', () => {
  const { ctx, route, snapshot } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  route.network = { entry: 'N01', seq: 1, nodes: [{ id: 'N01', type: '决策点', stage: 'A', edges: [] }] };
  const editor = ctx.window.annotationEditor;
  ctx.editNodeBranches('N01', true);
  ctx.netSetRule('N01', 0, 0, 0, 'value', 'ready');
  editor.attachStagePlan('P', 'A', { template: editor.cfg().templates[0] }, 'node:N01:0');
  const copy = workbench();
  const draft = JSON.parse(ctx.captureDraft());
  assert.equal(validDraft(draft), true);
  copy.ctx.restoreDraft(draft);
  assert.deepEqual(copy.snapshot(), snapshot());
  assert.equal(copy.ctx.hasBranchDraftChanges(), true);
  copy.ctx.saveNodeBranches('N01');
  assert.equal(copy.snapshot().plans.length, 4);
  assert.equal(copy.snapshot().paths[0].network.nodes[1].plan_id, 'P004');
  assert.equal(validDraft(JSON.parse(copy.ctx.captureDraft())), true);
});

test('structured diagnosis exports the selected cancer only and validates fixed codes before saving', () => {
  const stage = [{ type: 'cTNM', t: 'T2', n: 'N0', m: '待确认', group: '待确认' }];
  const subtype = [{ site: '原发灶', molecular: '待确认', pathology: '黏液癌' }];
  const { ctx, snapshot, input } = workbench({ cancer: '乳腺癌' });
  ctx.createJudgment();
  const judgment = ctx.window.annotationEditor.state.judgments[3];
  Object.assign(judgment, { text: '合成诊断', category: '诊断、分期、分型', facts: ['F001'],
    clinicalByCancer: { '乳腺癌': { stage, subtype } } });
  for (const saved of [snapshot(), input()]) {
    const j = saved.judgments[0];
    assert.equal(j.stage, 'cT2N0');
    assert.equal(j.subtype, '分子分型 待确认，病理类型 黏液癌');
    assert.deepEqual(j.stage_records, stage);
    assert.deepEqual(j.subtype_records, subtype);
    assert.ok(!Object.hasOwn(j, 'clinicalByCancer'));
  }
  const state = ctx.window.annotationEditor.state;
  state.cancer = '胃癌';
  assert.equal(snapshot().judgments[0].stage, '待确认');
  state.cancer = '乳腺癌';
  judgment.clinicalByCancer['乳腺癌'].subtype[0].molecular = '自由描述';
  assert.throws(snapshot, /无效选项/);
  judgment.category = '治疗阶段';
  assert.ok(!Object.hasOwn(snapshot().judgments[0], 'subtype_records'));
});

test('existing issues are case-level, survive draft restore and retain their text when plans are deleted', () => {
  const { ctx, snapshot, input } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  const editor = ctx.window.annotationEditor;
  const before = snapshot();
  const original = JSON.parse(ctx.captureDraft());
  assert.equal(original.version, 5);
  assert.equal(validDraft(original), true);
  assert.deepEqual(original.annotations.existingIssues, []);
  assert.equal(original.counters.issue, 0);
  assert.equal(editor.createExistingIssue(), 'C001');
  const [a] = editor.state.existingIssues;
  a.problem = '  ';
  assert.deepEqual(snapshot(), before);
  assert.equal(editor.createExistingIssue(), 'C002');
  const b = editor.state.existingIssues[1];
  Object.assign(b, { problem: '合成问题', action: '当前处理', management: '后续计划', planIds: ['P002', 'P001'] });
  const issue = { id: 'C002', problem: b.problem, action: b.action, management: b.management, plan_ids: ['P002', 'P001'] };
  assert.deepEqual(snapshot(), { ...before, existing_issues: [issue] });
  assert.deepEqual(input().existing_issues, [issue]);
  a.action = '尚在填写';
  assert.equal(snapshot().existing_issues.length, 2);
  assert.deepEqual(input().existing_issues, [issue]);
  const draft = JSON.parse(ctx.captureDraft());
  assert.equal(draft.version, 5);
  assert.equal(validDraft(draft), true);
  const copy = workbench();
  copy.ctx.restoreDraft(draft);
  assert.equal(copy.ctx.captureDraft(), ctx.captureDraft());
  assert.deepEqual(copy.snapshot(), snapshot());
  copy.ctx.delP(1);
  assert.deepEqual(copy.snapshot().existing_issues[1], { ...issue, plan_ids: ['P001'] });
  copy.ctx.delP(0);
  assert.deepEqual(copy.snapshot().existing_issues[1], { ...issue, plan_ids: [] });
  copy.ctx.window.annotationEditor.state.existingIssues.length = 0;
  assert.equal(copy.snapshot().existing_issues, undefined);
  const afterDelete = JSON.parse(copy.ctx.captureDraft());
  assert.equal(validDraft(afterDelete), true);
  const again = workbench();
  again.ctx.restoreDraft(afterDelete);
  assert.equal(again.ctx.createExistingIssue(), 'C003');
  const fresh = workbench();
  fresh.ctx.restoreDraft(original);
  assert.deepEqual(fresh.snapshot(), before);
  assert.equal(fresh.ctx.createExistingIssue(), 'C001');
});

test('整框更新待补充事项时按 M 编号保留依据、原始说明和未删除的引用', () => {
  const { ctx, snapshot, input } = workbench({ missingInformation: [] });
  const editor = ctx.window.annotationEditor;
  const first = ctx.createMissingInfo('');
  const second = ctx.createMissingInfo('');
  const [a, b] = editor.state.missingInformation;
  a.item = '  ';
  assert.equal(snapshot().missing_information, undefined);
  a.insufficiency = '仅有摘要';
  assert.equal(snapshot().missing_information[0].insufficiency, '仅有摘要');
  assert.equal(input().missing_information, undefined);
  Object.assign(a, { item: '原始报告', decisionImpact: '影响结果核对' });
  b.item = '上次记录';
  assert.equal(editor.hasMissingInfoContent(a), true);
  assert.equal(editor.hasMissingInfoContent(b), true);
  const expected = { id: first, item: a.item, insufficiency: a.insufficiency, decision_impact: a.decisionImpact };
  assert.deepEqual(snapshot().missing_information[0], expected);
  assert.deepEqual(input().missing_information[0], expected);
  for (const mid of [first, second]) {
    ctx.linkStageGap('P', 'A', mid, '已核对');
    ctx.closeGapBranch();
  }
  const decisions = () => snapshot().paths[0].stages[0].decisions;
  const before = decisions();
  assert.deepEqual(before.map(d => d.missing_id), [first, second]);
  b.basis = { type: 'standard', name: '合成依据', location: '测试' };
  assert.equal(editor.referencedMissingInfo().has(second), true);
  assert.throws(() => editor.replaceMissingInfo([b, b]), /编号无效/);
  assert.throws(() => editor.replaceMissingInfo([{ ...b, id: 'M004' }]), /编号无效/);
  editor.replaceMissingInfo([{ ...b, item: '修改后的记录' }]);
  assert.deepEqual(decisions(), [before[1]]);
  assert.deepEqual(snapshot().missing_information.map(g => g.id), [second]);
  assert.equal(snapshot().missing_information[0].basis.name, '合成依据');
  assert.equal(editor.referencedMissingInfo().has(first), false);
  assert.equal(ctx.createMissingInfo('新增'), 'M003');
});

test('branch targets are scoped to the source and outcome, even when labels and outcome IDs repeat', () => {
  const { ctx, route, snapshot } = workbench({ cancer: '乳腺癌' });
  const editor = ctx.window.annotationEditor;
  const template = editor.cfg().templates[0];
  ctx.createMissingInfo('source');
  for (const mid of ['M001', 'M002']) {
    ctx.linkStageGap('P', 'A', mid, 'test');
    ctx.closeGapBranch();
  }
  const before = snapshot();
  editor.attachStagePlan('P', 'A', { template }, 'gap:M003:B1');
  assert.deepEqual(snapshot(), before);
  for (let i = 0; i < 2; i++) {
    editor.attachStagePlan('P', 'A', { planId: 'P001' }, 'gap:M002:B1');
    editor.attachStagePlan('P', 'A', { template }, 'gap:M001:B1');
  }
  const saved = snapshot();
  const stage = saved.paths[0].stages[0];
  assert.deepEqual(stage.plan_ids, ['P001', 'P002']);
  assert.equal(saved.plans.length, 4);
  assert.deepEqual(stage.decisions.map(d => d.branches[0].plan_ids), [['P004'], ['P001']]);
  ctx.openGapBranch('P', 'A', 'M002', 'B1');
  editor.attachStagePlan('P', 'A', { planId: 'P003' }, 'gap:M002:B1');
  editor.attachStagePlan('P', 'A', { template }, 'gap:M002:B1');
  assert.equal(ctx.hasBranchDraftChanges(), true);
  assert.deepEqual(snapshot(), saved);
  ctx.closeGapBranch(false, true);
  assert.deepEqual(snapshot(), saved);
  assert.equal(editor.stageRouteHeadings(route).branches.get('A').length, 2);
  ctx.delP(3);
  assert.deepEqual(snapshot().paths[0].stages[0].decisions[0].branches[0].plan_ids, []);
});

test('所属分支只跟随已保存的结果和第二页 M 事项，不写入方案或草稿', () => {
  const { ctx, route, snapshot } = workbench();
  const { state, stageRouteHeadings, planLocationsById } = ctx.window.annotationEditor;
  const read = id => {
    const loc = planLocationsById(new Map([[route.id, stageRouteHeadings(route)]]));
    return JSON.parse(JSON.stringify(loc.get(id)?.map(row => row.conditions)));
  };
  const original = snapshot().plans;
  ctx.linkAssessment(...key);
  assert.deepEqual(read('P001'), [[]]);
  ctx.linkStageGap(...key, '甲');
  ctx.branchPlanAction(...key, 'B1', 'link', 'P001');
  assert.deepEqual(read('P001'), [[]]);
  ctx.closeGapBranch();
  ctx.linkStageGap(...key, '乙');
  ctx.branchPlanAction(...key, 'B2', 'link', 'P001');
  ctx.closeGapBranch();
  const before = ctx.captureDraft();
  assert.deepEqual(read('P001'), [[{ source: 'M001 · source', result: '甲' }, { source: 'M001 · source', result: '乙' }]]);
  assert.deepEqual(read('P002'), [[]]);
  assert.equal(ctx.captureDraft(), before);
  assert.deepEqual(snapshot().plans, original);
  const saved = snapshot().paths[0].stages[0].decisions[0];
  assert.equal(saved.missing_id, 'M001');
  assert.deepEqual(saved.branches[0].conditions.any_of[0].all_of, [{ field: 'M001', op: '等于', value: '甲', neg: false }]);
  ctx.openGapBranch(...key, 'B1');
  ctx.gapCondSet(...key, 'B1', 0, 0, 'value', '修改中');
  assert.equal(read('P001')[0][0].result, '甲');
  ctx.closeGapBranch(false, true);
  state.missingInformation[0].item = '改名';
  assert.equal(read('P001')[0][0].source, 'M001 · 改名');
  ctx.replaceMissingInfo([]);
  assert.deepEqual(read('P001'), [[]]);
  route.stageLinks.push({ from: 'A', to: 'B', type: '条件分支', stageCriterion: '阶段入口条件' });
  assert.deepEqual(read('P003'), [[{ source: '进入阶段', result: '阶段入口条件' }]]);
  assert.deepEqual(read('P002'), [[]]);
  assert.deepEqual(snapshot().plans, original);
});

test('network decision targets accept templates and branch-only additional plans without changing shared endpoints', () => {
  const { ctx, route, snapshot } = workbench({ cancer: '乳腺癌' });
  route.network = { entry: 'N01', seq: 1, nodes: [{ id: 'N01', type: '决策点', stage: 'A', edges: [] }] };
  const editor = ctx.window.annotationEditor;
  const template = editor.cfg().templates[0];
  ctx.editNodeBranches('N01', true);
  editor.attachStagePlan('P', 'A', { template }, 'node:N01:0');
  ctx.saveNodeBranches('N01');
  assert.equal(snapshot().plans.length, 3);
  ctx.netSetRule('N01', 0, 0, 0, 'value', 'ready');
  ctx.saveNodeBranches('N01');
  assert.equal(snapshot().plans.length, 4);
  ctx.editNodeBranches('N01', true);
  ctx.netSetRule('N01', 1, 0, 0, 'value', 'second');
  editor.attachStagePlan('P', 'A', { planId: 'P004' }, 'node:N01:1');
  ctx.saveNodeBranches('N01');
  editor.attachStagePlan('P', 'A', { planId: 'P003' }, 'node:N01:1');
  const { nodes } = snapshot().paths[0].network;
  const [one, two] = nodes[0].edges;
  assert.equal(one.to, two.to);
  assert.equal(nodes[1].plan_id, 'P004');
  assert.equal(one.additional_plan_ids, undefined);
  assert.deepEqual(two.additional_plan_ids, ['P003']);
  const locations = editor.planLocationsById(new Map([[route.id, editor.stageRouteHeadings(route)]]));
  assert.deepEqual(Array.from(locations.get('P004')[0].conditions, row => row.result), ['ready', 'second']);
  assert.deepEqual(Array.from(locations.get('P003').find(l => l.stage.id === 'A').conditions, row => row.result), ['second']);
  assert.equal(locations.get('P003').find(l => l.stage.id === 'B').conditions.length, 0);
  ctx.delP(2);
  assert.equal(snapshot().paths[0].network.nodes[0].edges[1].additional_plan_ids, undefined);
});

test('negated conditions keep their meaning without a negation checkbox', () => {
  const { ctx, route, snapshot } = workbench();
  for (const [op, inverse] of [['等于', '不等于'], ['大于', '小于或等于'], ['小于', '大于或等于'], ['≥', '<']]) {
    assert.equal(ctx.comparisonOperator({ op, neg: true }), inverse);
    assert.equal(ctx.comparisonOperator({ op: inverse, neg: true }), op);
  }
  ctx.linkStageGap(...key, 'result');
  ctx.closeGapBranch();
  const branch = route.stages[0].missingLinks[0].branches[0];
  branch.groups[0][0].neg = true;
  ctx.openGapBranch(...key, 'B1');
  const html = ctx.gapBranchEditor(route);
  assert.doesNotMatch(html, /type="checkbox"|「非」/);
  assert.match(html, /value="不等于" selected/);
  ctx.gapCondSet(...key, 'B1', 0, 0, 'op', '大于');
  ctx.closeGapBranch();
  const condition = snapshot().paths[0].stages[0].decisions[0].branches[0].conditions.any_of[0].all_of[0];
  assert.equal(condition.op, '大于');
  assert.equal(condition.neg, false);
});

test('fixed clinical cards keep their position, hide empty placeholders and preserve partial work', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', pathway: emptyPath(), plans: [] });
  const editor = ctx.window.annotationEditor;
  const rows = editor.state.judgments;
  const order = () => Array.from(rows, j => j.id);
  assert.deepEqual(order(), ['J001', 'J002', 'J003']);
  assert.deepEqual(Array.from(rows, j => j.category), ['目前诊断', '前序治疗', '下一治疗阶段']);
  assert.ok(rows.every(j => j.fixed && !j.text));
  assert.deepEqual(snapshot().judgments, []);
  rows[0].facts.push('F001');
  rows[2].reason = '待核对';
  assert.deepEqual(snapshot().judgments.map(j => j.id), ['J001', 'J003']);
  assert.deepEqual(snapshot().judgments[0].fact_ids, ['F001']);
  assert.ok(!Object.hasOwn(snapshot().judgments[0], 'fixed'));
  assert.equal(ctx.createJudgment(), 'J004');
  assert.equal(ctx.createJudgment(), 'J005');
  assert.equal(snapshot().judgments.length, 2);
  rows[3].category = '治疗阶段';
  assert.equal(snapshot().judgments[2].category, '治疗阶段');
  ctx.delJ(0);
  ctx.moveJ(1, -1);
  ctx.moveJ(3, -1);
  assert.deepEqual(order(), ['J001', 'J002', 'J003', 'J004', 'J005']);
  ctx.moveJ(4, -1);
  assert.deepEqual(order(), ['J001', 'J002', 'J003', 'J005', 'J004']);
  ctx.delJ(4);
  assert.equal(ctx.createJudgment(), 'J006');
  assert.deepEqual(order(), ['J001', 'J002', 'J003', 'J005', 'J006']);
});

test('草稿只接受固定前三项，拒绝旧版本和错位类别时不覆盖当前标注', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  const rows = ctx.window.annotationEditor.state.judgments;
  rows[0].text = '合成诊断';
  ctx.createJudgment();
  Object.assign(rows[3], { category: '预后', text: '合成预后' });
  ctx.changeStageJudgment('P', 'A', 'J004');
  const draft = JSON.parse(ctx.captureDraft());
  assert.equal(draft.version, 5);
  assert.ok(validDraft(draft));
  const copy = workbench();
  copy.ctx.restoreDraft(structuredClone(draft));
  assert.deepEqual(copy.snapshot(), snapshot());
  assert.deepEqual(copy.snapshot().paths[0].stages[0].judgment_ids, ['J004']);
  assert.equal(copy.ctx.createJudgment(), 'J005');
  const before = copy.ctx.captureDraft();
  const invalid = [
    ...[1, 2, 3, 4].map(version => d => { d.version = version; }),
    d => { d.annotations.judgments.splice(1, 1); },
    d => { d.annotations.judgments[0].category = '预后'; },
    d => { delete d.annotations.judgments[1].fixed; },
    d => { d.annotations.judgments.reverse(); },
    d => { d.annotations.judgments[3].fixed = true; },
    d => { d.counters.judgment = 3; },
  ];
  for (const mutate of invalid) {
    const wrong = structuredClone(draft);
    mutate(wrong);
    assert.equal(validDraft(wrong), false);
    assert.throws(() => copy.ctx.restoreDraft(wrong));
    assert.equal(copy.ctx.captureDraft(), before);
  }
});

test('fixed diagnosis uses the verified suggestion until the doctor edits it, without exporting an untouched card', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', pathway: emptyPath(), plans: [] });
  const editor = ctx.window.annotationEditor;
  const j = editor.state.judgments[0];
  const stage = { ...editor.clinicalCodes.blank('stage'), t: 'T1b' };
  const subtype = { ...editor.clinicalCodes.blank('subtype'), pathology: '黏液癌' };
  editor.data.clinicalDraft = { cancer: '乳腺癌', stage: { rows: [stage], factIds: ['F001'] }, subtype: { rows: [subtype], factIds: ['F001'] } };
  assert.deepEqual(snapshot().judgments, []);
  j.text = '测试';
  assert.deepEqual(snapshot().judgments[0].stage_records, [stage]);
  assert.deepEqual(snapshot().judgments[0].subtype_records, [subtype]);
  editor.review.drafts.set('F001', { text: '来源有变化' });
  assert.equal(snapshot().judgments[0].stage_records[0].t, '待确认');
  editor.review.drafts.clear();
  j.text = '';
  j.clinicalByCancer = { '乳腺癌': editor.initialClinicalSelection(true) };
  const selected = j.clinicalByCancer['乳腺癌'];
  selected.stage[0].t = 'T2';
  selected.included = { stage: true };
  selected.annotated = { stage: [['t']], subtype: [[]] };
  assert.equal(snapshot().judgments[0].stage_records[0].t, 'T2');
  assert.equal(stage.t, 'T1b');
  assert.equal(editor.jDone(j), false);
});

test('breast diagnosis keeps unadopted suggestions separate from selected fields and preserves text across drafts', () => {
  const { ctx, snapshot, input } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  const editor = ctx.window.annotationEditor;
  const j = editor.state.judgments[0];
  const stage = { type: 'pTNM', t: 'T1b', n: 'N0', m: 'MX', group: '待确认' };
  const subtype = { site: '原发灶', pathology: '黏液癌', molecular: '待确认' };
  editor.data.clinicalDraft = { cancer: '乳腺癌', stage: { rows: [stage], factIds: ['F001'] },
    subtype: { rows: [subtype], factIds: ['F001'] } };
  const selected = editor.initialClinicalSelection(true);
  j.clinicalByCancer = { '乳腺癌': selected };
  selected.included = {};
  selected.subtype.push(editor.clinicalCodes.blank('subtype'));
  selected.annotated = { stage: [[]], subtype: [[], []] };
  assert.deepEqual(snapshot().judgments, []);
  assert.equal(editor.hasJudgmentText(j), false);
  assert.equal(ctx.relRefs().some(row => row.id === j.id), false);
  selected.annotated.stage[0] = ['type', 't'];
  selected.included.stage = true;
  const partial = snapshot().judgments[0];
  assert.equal(partial.text, 'pT1b');
  assert.deepEqual(partial.diagnosis_included, { stage: true, subtype: false });
  assert.deepEqual(partial.stage_records[0], stage);
  assert.deepEqual(partial.subtype_records[0], subtype);
  selected.included = { stage: true, subtype: true };
  Object.assign(selected.subtype[1], { site: '转移灶', molecular: '三阴性' });
  selected.annotated = { stage: [['type', 't', 'n', 'm']], subtype: [['site', 'pathology'], ['site', 'molecular']] };
  const summary = 'pT1bN0MX · 原发灶 黏液癌 / 转移灶 分子分型 三阴性';
  assert.equal(editor.clinicalText(j), summary);
  assert.equal(j.text, '');
  assert.equal(j.facts.length, 0);
  assert.equal(editor.jDone(j), false);
  j.facts.push('F001');
  j.certainty = '明确';
  assert.equal(editor.jDone(j), true);
  ctx.changeStageJudgment('P', 'A', 'J001');
  editor.state.plans[0].basedOn.push('J001');
  assert.equal(ctx.relRefs().find(row => row.id === 'J001').text, summary);
  for (const result of [snapshot(), input()]) {
    const saved = result.judgments[0];
    assert.equal(saved.text, summary);
    assert.equal(saved.diagnosis_summary, summary);
    assert.deepEqual(saved.diagnosis_included, { stage: true, subtype: true });
    assert.deepEqual(saved.subtype_records, [subtype, { site: '转移灶', molecular: '三阴性', pathology: '待确认' }]);
    assert.deepEqual(saved.stage_records, [stage]);
    assert.deepEqual(result.paths[0].stages[0].judgment_ids, ['J001']);
    assert.deepEqual(result.plans[0].judgment_ids, ['J001']);
  }
  j.text = '保留原文';
  assert.equal(snapshot().judgments[0].text, '保留原文 · ' + summary);
  assert.equal(snapshot().judgments[0].diagnosis_summary, '保留原文 · ' + summary);
  const draft = JSON.parse(ctx.captureDraft());
  assert.equal(validDraft(draft), true);
  const copy = workbench();
  copy.ctx.restoreDraft(draft);
  assert.deepEqual(copy.snapshot(), snapshot());
  editor.state.cancer = '胃癌';
  const other = snapshot().judgments[0];
  assert.equal(other.diagnosis_summary, undefined);
  assert.equal(other.text, '保留原文');
  editor.state.cancer = '乳腺癌';
  selected.subtype[1].pathology = '浸润性导管癌';
  assert.throws(snapshot, /分期或分型含无效选项/);
});

test('指南预置目录仅提供各系列当前版本，精要本和原刊可分别引用', () => {
  const { ctx } = workbench();
  const refs = ctx.window.annotationEditor.referencesByCancer;
  const titles = cancer => Array.from(refs[cancer]).filter(r => r.type === 'guideline').map(r => r.name);
  assert.deepEqual(titles('乳腺癌'), [
    '中国抗癌协会与中华医学会肿瘤学分会乳腺癌诊治指南与规范（2027年版精要本）',
    '中国抗癌协会乳腺癌诊治指南与规范（2027年版）',
    '中国临床肿瘤学会（CSCO）乳腺癌诊疗指南 2026',
    '中华医学会乳腺外科临床实践指南（2026版）',
    '中国晚期乳腺癌规范诊疗指南（2026版）',
    '乳腺癌诊疗指南（2022年版）',
  ]);
  assert.deepEqual(titles('胃癌'), ['中国临床肿瘤学会（CSCO）胃癌诊疗指南 2026', '胃癌诊疗指南（2022年版）']);
  assert.deepEqual(titles('肝癌'), ['原发性肝癌诊疗指南（2026年版）']);
});

test('所有模板保留安全核对项，创建方案时不再预填或导出独立条件', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', pathway: emptyPath(), plans: [] });
  const editor = ctx.window.annotationEditor;
  let total = 0, breastTemplates = 0;
  for (const cancer of editor.CANCERS) {
    editor.state.cancer = cancer;
    for (const template of editor.cfg().templates) {
      const plan = ctx.createTemplatePlan(template);
      const row = snapshot().plans.at(-1);
      total++;
      assert.equal(plan.type_confirmed, false);
      assert.equal(row.text, template.name);
      assert.equal(row.plan_type, template.type);
      assert.equal(row.scenario, template.scenario);
      assert.ok(row.subtypes.length);
      assert.ok(!('condGroups' in plan));
      assert.ok(!('conditions' in row));
      assert.equal(editor.needsTemplateReview(plan), false);
      assert.ok(row.safety_cases.plan.baseline && row.safety_cases.plan.monitor);
      assert.ok(editor.planSafetyReference(plan).startsWith('https://'));
      assert.equal(row.drugs?.length || 0, template.drugs?.length || 0);
      assert.deepEqual(Object.keys(plan.details), [plan.plan_type]);
      assert.deepEqual(Array.from(plan.drugs, d => d.safetyKey), (row.drugs || []).map(d => d.id));
      for (const drug of [...(template.drugs || []), ...plan.drugs, ...(row.drugs || [])]) {
        assert.ok(!Object.hasOwn(drug, '剂量/方案'));
      }
      assert.deepEqual(row.fact_ids, []);
      assert.deepEqual(row.judgment_ids, []);
      for (const key of ['tier', 'intent', 'safety_rules', 'safety_notes', 'reasoning']) assert.ok(!(key in row));
      assert.equal(row.basis, undefined);
      if (cancer === '乳腺癌') {
        assert.ok((row.drugs || []).every(d => d['给药途径']));
        assert.equal(row.evidence, undefined);
        assert.equal(template.level, undefined);
        breastTemplates++;
      }
      for (const drug of row.drugs || []) {
        if (['仑伐替尼', '替吉奥'].includes(drug['药物名称'])) {
          assert.equal(drug['单次剂量'], undefined);
        }
      }
    }
  }
  assert.equal(total, 43);
  assert.equal(breastTemplates, 27);
});

test('药物模板保留剂量、频次和给药日的独立字段，按当前分类导出方案详情', () => {
  const { ctx, snapshot } = workbench({ cancer: '胃癌', pathway: emptyPath(), plans: [] });
  const editor = ctx.window.annotationEditor;
  const plan = ctx.createTemplatePlan(editor.cfg().templates.find(t => t.name === 'XELOX 辅助化疗'));
  plan.details['放射治疗'] = { '总剂量（Gy）': '合成值' };
  const before = snapshot().plans[0];
  assert.deepEqual(before.details, { '计划周期数': '8', '周期长度（天）': '21' });
  assert.deepEqual(before.drugs[0], {
    id: 'drug-1', '药物名称': '卡培他滨', '单次剂量': '1000', '剂量单位': 'mg/m²', '给药频次': 'bid', '给药日': 'd1-14',
  });
  editor.state.cancer = '宫颈癌';
  ctx.createTemplatePlan(editor.cfg().templates.find(t => t.name === '新辅助化疗'));
  const { drugs } = snapshot().plans[1];
  assert.deepEqual(drugs[1], { id: 'drug-2', '药物名称': '卡铂', '单次剂量': 'AUC5', '给药频次': 'q3w' });
});

test('读取含旧字段的草稿时不改原记录，导出和评分输入均排除方案条件，保留分支条件', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌' });
  const editor = ctx.window.annotationEditor;
  ctx.linkStageGap('P', 'A', 'M001', '分支结果');
  ctx.attachStagePlan('P', 'A', { planId: 'P003' }, 'gap:M001:B1');
  ctx.closeGapBranch();
  const initial = snapshot();
  const groups = ['>', '<'].map(op => [{ field: '已存指标', op, value: '2', neg: false }]);
  editor.state.plans[0].condGroups = groups;
  const draft = JSON.parse(ctx.captureDraft());
  const copy = workbench();
  copy.ctx.restoreDraft(draft);
  assert.deepEqual(copy.snapshot(), initial);
  const restored = copy.ctx.window.annotationEditor;
  assert.deepEqual(JSON.parse(copy.ctx.captureDraft()).annotations.plans[0].condGroups, groups);
  assert.ok(!('conditions' in copy.ctx.caseAnnotations().plans[0]));
  const previous = copy.snapshot();
  previous.plans[0].conditions = { any_of: groups.map(all_of => ({ all_of })) };
  assert.ok(!('conditions' in copy.ctx.rubricInput(previous).plans[0]));
  const branch = initial.paths[0].stages[0].decisions[0].branches[0];
  assert.equal(branch.conditions.any_of[0].all_of[0].value, '分支结果');
  const locations = restored.planLocationsById(new Map(restored.state.paths.map(p => [p.id, restored.stageRouteHeadings(p)])));
  assert.equal(locations.get('P001')[0].conditions.length, 0);
  copy.ctx.createTemplatePlan(restored.cfg().templates[0]);
  assert.ok(!('conditions' in copy.snapshot().plans.at(-1)));
});

test('invalid drops never create orphans and doctors can edit a linked card without mutating other instances', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', scenario: '复发/转移', pathway: emptyPath(), plans: [] });
  const editor = ctx.window.annotationEditor;
  const template = editor.cfg().templates.find(t => t.name === 'THP 双靶联合化疗');
  const original = JSON.stringify(template);
  const path = editor.state.paths[0];
  const [a, b] = path.stages;
  ctx.attachStagePlan(path.id, 'invalid', { template });
  ctx.attachStagePlan(path.id, a.id, { template: { ...template } });
  ctx.attachStagePlan(path.id, a.id, { planId: 'P404' });
  assert.deepEqual(snapshot().plans, []);
  ctx.attachStagePlan(path.id, a.id, { template });
  ctx.attachStagePlan(path.id, a.id, { template });
  ctx.attachStagePlan(path.id, a.id, { planId: 'P001' });
  ctx.attachStagePlan(path.id, b.id, { planId: 'P001' });
  assert.equal(snapshot().plans.length, 1);
  assert.deepEqual(snapshot().paths[0].stages.slice(0, 2).map(s => s.plan_ids), [['P001'], ['P001']]);
  const first = editor.state.plans[0];
  first.drugs[0]['药物名称'] = 'test';
  first.safetyCases.plan.baseline = 'test';
  first.basis.location = 'test';
  first.evidence = 'test';
  assert.equal(editor.planSafetyReference(first), '');
  assert.equal(editor.needsTemplateReview(first), true);
  const next = ctx.createTemplatePlan(template);
  assert.notEqual(next.drugs[0]['药物名称'], 'test');
  assert.notEqual(next.safetyCases.plan.baseline, 'test');
  assert.notEqual(next.basis.location, 'test');
  assert.notEqual(next.evidence, 'test');
  assert.equal(JSON.stringify(template), original);
});

test('跨路径同号引用在一张列表内按原编号定位，改号后保留分支草稿和本例标注', () => {
  const { ctx, route, snapshot } = workbench({ cancer:'乳腺癌', scenario:'初诊评估', paths: [
    { id: 'PT011', name: 'test', stages: [{ id: 'A', name: 'stage', plans: ['P002'] }], relations: [] },
  ] });
  const editor = ctx.window.annotationEditor;
  const initial = snapshot();
  const phases = ctx.treatmentStages();
  assert.equal(phases.length, 3);
  assert.equal(editor.treatmentLocations().size, 3);
  const html = ctx.treatmentEditorHTML(new Map(editor.state.paths.map(p => [p.id, ctx.stageRouteHeadings(p)])));
  assert.match(html, /data-route-path="PT011" data-stage-id="A"/);
  assert.match(html, /data-route-path="P" data-stage-id="A"/);
  assert.doesNotMatch(html, /模块名称|新建模块|删除模块|pz-tab/);
  assert.deepEqual(snapshot(), initial);
  ctx.linkStageGap(...key);
  ctx.gapCondSet(...key, 'B1', 0, 0, 'value', 'ready');
  ctx.branchPlanAction(...key, 'B1', 'link', 'P003');
  assert.equal(ctx.changeTreatmentOrder('PH3',1), true);
  assert.equal(editor.state.paths[0], route);
  assert.equal(ctx.hasBranchDraftChanges(), true);
  assert.equal(ctx.treatmentStages()[0].tasks[0].pid, 'P');
  assert.equal(ctx.treatmentStages()[1].tasks[0].pid, 'PT011');
  assert.deepEqual(snapshot().treatment_stages.map(g=>g.id), ['PH1','PH3','PH2']);
  const draft = JSON.parse(ctx.captureDraft());
  assert.equal(draft.version, 5);
  assert.equal(validDraft(draft), true);
  const restored = workbench();
  restored.ctx.restoreDraft(draft);
  assert.deepEqual(restored.snapshot(), snapshot());
  restored.ctx.closeGapBranch();
  assert.deepEqual(restored.snapshot().paths[0].stages[0].decisions[0].branches[0].plan_ids, ['P003']);
  const moved = restored.snapshot().paths[1];
  assert.equal(initial.paths[1].stages[0].order, 3);
  assert.deepEqual(moved, {...initial.paths[1],stages:[{...initial.paths[1].stages[0],order:1}]});
  assert.equal(ctx.canUndoTreatmentOrder(), true);
  ctx.undoTreatmentOrder();
  assert.equal(ctx.treatmentStages().length, 3);
  assert.equal(ctx.hasBranchDraftChanges(), true);
});

test('同号阶段独立记录决策，改号排序时保留本例补充与关系', () => {
  const {ctx,snapshot,input}=workbench({cancer:'乳腺癌',scenario:'初诊评估',pathway:emptyPath(),plans:[]});
  const editor=ctx.window.annotationEditor;
  const groups=ctx.treatmentStages();
  const count=groups.length;
  const first=editor.state.paths[0];
  const task=first.stages[0];
  const id=task.id;
  task.plans.push(...['P001','P002']);
  editor.state.plans.push(...['P001','P002'].map(id=>({id,text:id,facts:[],basedOn:[],plan_type:'药物治疗',details:{'药物治疗':{}},drugs:[]})));
  task.decisionMode='方案明确';
  task.planUses={P001:{tier:'1A',adjustment:'仅用于此处'}};
  first.relations.push({id:'RL001',type:'alternative',stage_id:id,plan_ids:['P001','P002']});
  ctx.addTreatmentStage();
  const last=ctx.treatmentStages().at(-1);
  assert.equal(ctx.changeTreatmentOrder(last.id,1),true);
  const added=last.tasks[0];
  assert.equal(ctx.treatmentStages().length,count+1);
  ctx.linkAssessment(added.pid,added.sid,'M001');
  const item=ctx.gapStage(added.pid,added.sid);
  item.decisionMode='方向未定';
  assert.equal(task.missingLinks,undefined);
  assert.equal(item.missingLinks[0].branches.length,0);
  assert.equal(ctx.treatmentStages()[0].tasks[0].sid,id);
  assert.equal(ctx.treatmentStages()[1].id,last.id);
  assert.ok(snapshot().treatment_stages.every(g=>g.tasks.length===1));
  const saved=snapshot();
  assert.deepEqual(saved.treatment_stages,input().treatment_stages);
  assert.equal(saved.paths[0].stages.find(s=>s.id===id).plan_uses[0].adjustment,'仅用于此处');
  assert.equal(saved.paths[0].relations[0].stage_id,id);
  const draft=JSON.parse(ctx.captureDraft());
  assert.equal(validDraft(draft),true);
  const copy=workbench();
  copy.ctx.restoreDraft(draft);
  assert.deepEqual(copy.snapshot(),saved);
  assert.deepEqual(JSON.parse(copy.ctx.captureDraft()),draft);
  const combined=structuredClone(draft);
  const rows=combined.annotations.treatmentStages;
  rows[0].tasks.push(rows.splice(1,1)[0].tasks[0]);
  assert.equal(validDraft(combined),false);
  assert.throws(()=>copy.ctx.restoreDraft(combined),/任务引用无效/);
  assert.equal(ctx.canUndoTreatmentOrder(),true);
  ctx.undoTreatmentOrder();
  assert.equal(ctx.treatmentStages().at(-1).id,last.id);
});

test('一个阶段一项决策，不显示新增决策或合并入口，删除阶段需确认且保留方案库',()=>{
  const {ctx,route,snapshot}=workbench({cancer:'乳腺癌',scenario:'初诊评估'});
  const html=ctx.treatmentEditorHTML(new Map([[route.id,ctx.stageRouteHeadings(route)]]));
  assert.equal((html.match(/data-phase-id=/g)||[]).length,2);
  assert.equal((html.match(/<details class="stage-advanced"/g)||[]).length,2);
  assert.doesNotMatch(html,/data-add-task|添加任务|data-extra-decision|data-merge-phase|data-task-handle|data-phase-handle|stage-grip|取消移动|另记一项独立决策|并入此阶段/);
  const before=snapshot();
  ctx.confirm=()=>false;
  ctx.removeTreatmentStage('PH1');
  assert.deepEqual(snapshot(),before);
  ctx.confirm=()=>true;
  ctx.removeTreatmentStage('PH1');
  assert.equal(ctx.treatmentStages().length,1);
  ctx.removeTreatmentStage('PH2');
  assert.equal(ctx.treatmentStages().length,0);
  assert.deepEqual(snapshot().plans,before.plans);
  ctx.addTreatmentStage();
  assert.equal(ctx.treatmentStages().length,1);
  assert.equal(validDraft(JSON.parse(ctx.captureDraft())),true);
});

test('改号与条件或复评冲突时保留标注，同号阶段之间不能设置先后',()=>{
  const {ctx,route,snapshot}=workbench();
  route.stageLinks.push({from:'A',to:'B',type:'条件分支',stageCriterion:'已有明确结果',timing:'原间隔'});
  const original=snapshot();
  assert.equal(ctx.changeTreatmentOrder('PH2',1),false);
  assert.equal(ctx.changeTreatmentOrder('PH1',3),false);
  assert.deepEqual(snapshot(),original);
  ctx.addTreatmentStage();
  assert.equal(ctx.changeTreatmentOrder('PH3',2),true);
  const places=ctx.treatmentLocations(),sibling=ctx.treatmentStages()[2].tasks[0].sid;
  const check=(sid,rows)=>ctx.alignTaskConnections(places,'P',sid,rows);
  assert.match(check('B',[{type:'序贯',to:'A'}]),/后续阶段/);
  assert.match(check('B',[{type:'序贯',to:sibling}]),/相同序号/);
  assert.equal(check('B',[{type:'返回复评',to:'A'}]),'');
  assert.match(check('A',[{type:'返回复评',to:'B'}]),/前面/);
  const rows=[{type:'序贯',to:'B'},{type:'序贯',to:sibling}];
  assert.equal(check('A',rows),'');
  assert.ok(rows.every(r=>r.parallel));
  assert.equal(check('A',[rows[0]]),'');
  assert.equal(rows[0].parallel,false);
});

test('有条件的阶段改为并行后保留条件和间隔，恢复先后时清除并行标记',()=>{
  const {ctx,route,snapshot}=workbench();
  route.stages.push({id:'C',plans:[]});
  route.stageLinks.push({from:'A',to:'B',type:'条件分支',stageCriterion:'结果甲',timing:'原间隔'},
    {from:'A',to:'C',type:'条件分支',stageCriterion:'结果乙'});
  const before=snapshot().paths[0].stage_relations;
  assert.equal(ctx.changeTreatmentOrder('PH3',2),true);
  assert.deepEqual(snapshot().paths[0].stage_relations,before.map(e=>({...e,parallel:true})));
  assert.equal(ctx.changeTreatmentOrder('PH3',3),true);
  assert.deepEqual(snapshot().paths[0].stage_relations,before);
});

test('撤销改号恢复行序，保留后来编辑的阶段名',()=>{
  const {ctx,route,snapshot}=workbench();
  route.stages[0].name='原阶段';
  assert.equal(ctx.changeTreatmentOrder('PH1',12),true);
  assert.deepEqual(snapshot().treatment_stages.map(g=>g.order),[2,12]);
  route.stages.find(s=>s.id==='A').name='改名后的阶段';
  ctx.undoTreatmentOrder();
  assert.equal(ctx.treatmentStages()[0].id,'PH1');
  assert.equal(snapshot().treatment_stages[0].name,'改名后的阶段');
  assert.deepEqual(snapshot().treatment_stages.map(g=>g.order),[1,2]);
});

test('恢复曾拖动的草稿时按数字升序展示，同号按原相对顺序，读取不改写原草稿',()=>{
  const {ctx,route}=workbench({cancer:'乳腺癌',scenario:'初诊评估'});
  route.stages.push({id:'C',plans:[]});
  assert.equal(ctx.changeTreatmentOrder('PH1',2),true);
  assert.equal(ctx.changeTreatmentOrder('PH3',12),true);
  const draft=JSON.parse(ctx.captureDraft());
  draft.annotations.treatmentStages.reverse();
  const copy=workbench();
  copy.ctx.restoreDraft(draft);
  const editor=copy.ctx.window.annotationEditor;
  const html=copy.ctx.treatmentEditorHTML(new Map(editor.state.paths.map(p=>[p.id,copy.ctx.stageRouteHeadings(p)])));
  const ids=['PH2','PH1','PH3'];
  assert.deepEqual([...html.matchAll(/data-phase-id="(PH\d+)"/g)].map(m=>m[1]),ids);
  assert.deepEqual(copy.snapshot().treatment_stages.map(g=>g.id),ids);
  assert.deepEqual(JSON.parse(copy.ctx.captureDraft()),draft);
  assert.equal(copy.ctx.changeTreatmentOrder('PH3',2),true);
  assert.deepEqual(JSON.parse(copy.ctx.captureDraft()).annotations.treatmentStages.map(g=>g.id),ids);
});

test('空治疗列表仍可明确选用原有阶段模板，不替换已有阶段',()=>{
  const {ctx,snapshot}=workbench({cancer:'肺癌',pathway:emptyPath(),plans:[]});
  const options=ctx.window.annotationEditor.PATH_TPL['肺癌'];
  const index=options.findIndex(t=>t.name==='免疫治疗线序');
  assert.match(ctx.treatmentEditorHTML(new Map()),/从模板添加阶段/);
  ctx.startTreatmentTemplate(index);
  const original=snapshot();
  assert.deepEqual(original.paths[0].stages.map(s=>s.name),Array.from(options[index].stages));
  ctx.startTreatmentTemplate(0);
  assert.deepEqual(snapshot(),original);
});

test('不同历史来源的方案可禁止联用，跨来源检测冲突且解除最后引用时清除',()=>{
  const {ctx,route,snapshot}=workbench({paths:[
    {id:'PT012',name:'历史',stages:[{id:'A',plans:['P003']}],relations:[]}
  ]});
  route.stages[1].plans=[];
  const other=ctx.window.annotationEditor.state.paths[1];
  assert.equal(ctx.addRestriction(route,'P001','P003','依据'),'');
  assert.match(ctx.addRestriction(other,'P003','P001','重复'),/已有关系/);
  const [restriction] = snapshot().paths[0].relations;
  assert.equal(restriction.safety, true);
  assert.equal(restriction.from, 'P001');
  assert.equal(restriction.to, 'P003');
  ctx.pathStageDelRef('PT012','A','P003');
  assert.equal(snapshot().paths[0].relations.length,0);
});

test('only an explicit treatment scenario seeds a treatment outline with the configured stages', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', pathway: emptyPath(), plans: [] });
  assert.equal(snapshot().paths.length, 0);
  const templates = ctx.window.annotationEditor.PATH_TPL['乳腺癌'];
  assert.equal(new Set(templates.map(t => t.scenario)).size, templates.length);
  for (const template of templates) {
    ctx.setTreatmentScenario(template.scenario);
    const data = snapshot();
    assert.equal(data.paths.length, 1);
    assert.equal(data.plans.length, 0);
    assert.equal(data.paths[0].name, template.name);
    assert.deepEqual(data.paths[0].stages.map(s=>s.name), Array.from(template.stages));
    assert.equal(ctx.treatmentStages().length,template.stages.length);
  }
  ctx.setTreatmentScenario('');
  assert.equal(snapshot().paths.length, 0);
});

test('switching scenario cannot replace a path with an unsaved branch or an existing plan reference', () => {
  const { ctx, snapshot } = workbench({ cancer: '乳腺癌', scenario: '术后辅助', pathway: emptyPath() });
  const original = snapshot().paths;
  const ids = [original[0].id, original[0].stages[0].id, 'M001'];
  ctx.linkStageGap(...ids);
  ctx.gapCondSet(...ids, 'B1', 0, 0, 'value', 'ready');
  ctx.branchPlanAction(...ids, 'B1', 'link', 'P003');
  ctx.setTreatmentScenario('初诊评估');
  assert.deepEqual(snapshot().paths, original);
  assert.equal(ctx.hasBranchDraftChanges(), true);
  ctx.closeGapBranch();
  const edited = snapshot().paths;
  assert.notDeepEqual(edited, original);
  ctx.setTreatmentScenario('复发/转移');
  assert.deepEqual(snapshot().paths, edited);
});

test('同一张方案按结果独立填写，分组只作用于该结果，删除后保留另一处', () => {
  const { ctx, snapshot, input, route } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  const plan = ctx.window.annotationEditor.state.plans[0];
  const [stage] = route.stages;
  ctx.linkStageGap(...key);
  typeCondition(ctx, '满足甲');
  for (const id of ['P001', 'P002', 'P003']) ctx.branchPlanAction(...key, 'B1', 'link', id);
  ctx.closeGapBranch();
  const direct = ctx.scopeFor(route, stage), branch = ctx.scopeFor(route, stage, 'gap:M001:B1');
  ctx.updatePlanUse(plan, direct, { ...ctx.planForUse(plan, direct), tier: '1A' });
  ctx.updatePlanUse(plan, branch, { ...ctx.planForUse(plan, branch), tier: '2B', adjustment: '仅甲适用' });
  ctx.openStagePlanRelation('P', 'A');
  ctx.saveStagePlanRelation('P');
  ctx.openStagePlanRelation('P', 'A', branch.key);
  ctx.setStageRelDraft('type', 'concurrent');
  for (const id of ['P001', 'P002', 'P003']) ctx.changeGroupMember(id);
  const pending = JSON.parse(ctx.captureDraft());
  assert.equal(validDraft(pending), true);
  assert.equal(pending.version, 5);
  assert.equal(pending.counters.issue, 0);
  assert.equal(snapshot().paths[0].relations.length, 1);
  const copy = workbench();
  copy.ctx.restoreDraft(pending);
  copy.ctx.saveStagePlanRelation('P');
  ctx.saveStagePlanRelation('P');
  assert.deepEqual(copy.snapshot(), snapshot());
  for (const data of [snapshot(), input()]) {
    const [path] = data.paths, [s] = path.stages;
    assert.equal(data.plans[0].tier, undefined);
    assert.equal(s.plan_uses[0].tier, '1A');
    const result = s.decisions[0].branches[0];
    assert.equal(result.plan_uses[0].tier, '2B');
    assert.equal(result.plan_uses[0].adjustment, '仅甲适用');
    assert.equal(path.relations[0].type, 'alternative');
    for (const group of path.relations) {
      assert.ok(Array.isArray(group.plan_ids));
      assert.ok(!Object.hasOwn(group, 'from') && !Object.hasOwn(group, 'to'));
    }
    assert.equal(path.relations[1].outcome_id, 'B1');
    assert.equal(path.relations[1].missing_id, 'M001');
    assert.deepEqual(path.relations[1].plan_ids, result.plan_ids);
  }
  assert.match(ctx.addRestriction(route, 'P003', 'P002', '冲突演示'), /冲突/);
  const saved = JSON.parse(ctx.captureDraft());
  assert.equal(validDraft(saved), true);
  saved.annotations.paths[0].relations[1].outcome_id = 'B2';
  assert.equal(validDraft(saved), false);
  ctx.openGapBranch(...key, 'B1');
  const editing = ctx.stageUses(route, stage).find(u => u.draft);
  ctx.updatePlanUse(plan, editing, { ...ctx.planForUse(plan, editing), tier: '3' });
  assert.equal(snapshot().paths[0].stages[0].decisions[0].branches[0].plan_uses[0].tier, '2B');
  ctx.closeGapBranch(false, true);
  ctx.confirm = () => true;
  ctx.removeGapBranch(...key, 'B1');
  assert.equal(route.relations.length, 1);
  assert.equal(snapshot().paths[0].stages[0].plan_uses[0].tier, '1A');
  assert.equal(ctx.addRestriction(route, 'P003', 'P002', '安全限制'), '');
  assert.equal(route.relations[1].safety, true);
});

test('方案列表按首次使用位置排序，草稿标明来源，取消或收起不改变已存方案', () => {
  const { ctx, route, snapshot } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  const [a, b] = route.stages;
  a.plans = ['P003'];
  b.plans = ['P001', 'P003'];
  const before = snapshot();
  const initial = ctx.planUsesById();
  assert.deepEqual([...initial.keys()], ['P003', 'P001']);
  assert.deepEqual(Array.from(initial.get('P003'), u => u.stage.id), ['A', 'B']);
  assert.equal(initial.has('P002'), false);
  ctx.linkStageGap(...key);
  typeCondition(ctx, '合成条件');
  ctx.branchPlanAction(...key, 'B1', 'link', 'P002');
  const pending = ctx.planUsesById();
  assert.deepEqual([...pending.keys()], ['P003', 'P002', 'P001']);
  assert.equal(pending.get('P002')[0].draft, true);
  assert.equal(pending.get('P002')[0].key, 'gap:M001:B1');
  assert.deepEqual(snapshot(), before);
  ctx.closeGapBranch(false, true);
  assert.equal(ctx.planUsesById().has('P002'), false);
  const draft = ctx.captureDraft();
  ctx.openPlanCard('P003', false, route.id, b.id, '', true);
  assert.equal(ctx.currentPlanView().inList, true);
  assert.equal(ctx.currentPlanView().use.stage, b);
  ctx.closePlanView();
  assert.equal(ctx.currentPlanView(), null);
  assert.equal(ctx.captureDraft(), draft);
  assert.deepEqual(snapshot(), before);
});

test('调整引用场景不改变方案分类和同步用药', () => {
  const { ctx, snapshot, route } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  const plan = ctx.window.annotationEditor.state.plans[0];
  Object.assign(plan, { scenario: '同步放化疗', plan_type: '放射治疗', drugs: [{ safetyKey: 'drug-1', '药物名称': '合成药物' }] });
  const before = snapshot().plans[0];
  const use = ctx.scopeFor(route, route.stages[0]);
  ctx.updatePlanUse(plan, use, { ...ctx.planForUse(plan, use), scenario: '术后辅助', tier: '1B' });
  const data = snapshot();
  assert.deepEqual(data.plans[0], { ...before, tier: '1B' });
  assert.equal(data.paths[0].stages[0].plan_uses[0].scenario, '术后辅助');
  assert.equal(data.plans[0].drugs.length, 1);
});

test('仅供分析的事实和本次引用理由不进入评测输入，错误引用会被检出', () => {
  const { ctx, input, route, snapshot } = workbench({ cancer: '乳腺癌', scenario: '初诊评估' });
  vm.runInContext("facts.push({id:'F002',text:'仅分析',report_usage:'analysis_only'})", ctx);
  const [stage] = route.stages;
  stage.planUses = { P001: { facts: ['F001', 'F002'], reasoning: '不应发送', tier: '1A' } };
  const row = input().paths[0].stages[0].plan_uses[0];
  assert.deepEqual(row.fact_ids, ['F001']);
  assert.equal(row.reasoning, undefined);
  assert.equal(row.tier, '1A');
  assert.equal(snapshot().paths[0].stages[0].plan_uses[0].reasoning, '不应发送');
  stage.planUses.P001.facts.push('F009');
  assert.throws(input, /P001.*F009/);
});

function typeCondition(ctx, value) {
  ctx.gapCondSet(...key, 'B1', 0, 0, 'value', value);
}

test('a new branch and its source link remain private through invalid saves and cancellation', () => {
  const { ctx, snapshot, input, route } = workbench();
  const before = snapshot(), request = input();
  ctx.linkStageGap(...key);
  ctx.closeGapBranch();
  typeCondition(ctx, '结果待回');
  ctx.closeGapBranch();
  assert.equal(route.stages[0].missingLinks, undefined);
  typeCondition(ctx, 'ready');
  ctx.branchPlanAction(...key, 'B1', 'link', 'P003');
  assert.equal(ctx.hasBranchDraftChanges(), true);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(input(), request);
  ctx.gapCondEdit(...key, 'B1', 0, -1);
  ctx.closeGapBranch();
  assert.deepEqual(snapshot(), before);
  ctx.closeGapBranch(false, true);
  assert.equal(ctx.hasBranchDraftChanges(), false);
  assert.deepEqual(snapshot(), before);
});

test('saved branch is stable through edits, validation errors and cancel, then replaced atomically', () => {
  const { ctx, snapshot, input } = workbench();
  ctx.linkStageGap(...key);
  typeCondition(ctx, 'saved');
  ctx.branchPlanAction(...key, 'B1', 'link', 'P001');
  ctx.closeGapBranch();
  const saved = snapshot(), request = input();
  ctx.openGapBranch(...key, 'B1');
  typeCondition(ctx, '');
  ctx.branchPlanAction(...key, 'B1', 'remove', 'P001');
  ctx.closeGapBranch();
  assert.deepEqual(snapshot(), saved);
  assert.deepEqual(input(), request);
  ctx.closeGapBranch(false, true);
  assert.deepEqual(snapshot(), saved);
  ctx.openGapBranch(...key, 'B1');
  typeCondition(ctx, 'changed');
  ctx.branchPlanAction(...key, 'B1', 'link', 'P002');
  assert.deepEqual(snapshot(), saved);
  ctx.closeGapBranch();
  const branches = snapshot().paths[0].stages[0].decisions[0].branches;
  assert.equal(branches.length, 1);
  assert.equal(branches[0].condition, 'changed');
  assert.deepEqual(branches[0].plan_ids, ['P001', 'P002']);
  assert.deepEqual(input().paths[0].stages[0].decisions[0].branches, branches);
});

test('stage evidence stays independent of plan evidence, including reorder, undo and source deletion', () => {
  const { ctx, route, snapshot, input } = workbench();
  // 删除和重排仅适用于第四项起的自定义结论，前三项固定不动。
  for (const text of ['结论一', '结论二', '']) {
    ctx.createJudgment();
    ctx.window.annotationEditor.state.judgments.at(-1).text = text;
  }
  const plans = snapshot().plans;
  const link = (stage, id, remove = false) => ctx.changeStageJudgment('P', stage, id, remove);
  link('A', 'J004');
  link('A', 'J005');
  link('A', 'J004');
  link('A', 'J006');
  link('A', 'M001');
  link('B', 'J004');
  for (const data of [snapshot(), input()]) {
    assert.deepEqual(data.paths[0].stages.map(s => s.judgment_ids), [['J004', 'J005'], ['J004']]);
  }
  ctx.moveJ(3, 1);
  assert.deepEqual(snapshot().paths[0].stages[0].judgment_ids, ['J004', 'J005']);
  assert.ok(!Object.hasOwn(snapshot().paths[0].stages[0], 'ref'));
  assert.equal(ctx.changeTreatmentOrder('PH1',3),true);
  assert.deepEqual(snapshot().paths[0].stages[0].judgment_ids, ['J004']);
  link('A', 'J004', true);
  assert.ok(ctx.canUndoTreatmentOrder());
  ctx.undoTreatmentOrder();
  assert.deepEqual(snapshot().paths[0].stages.map(s => s.judgment_ids), [['J005'], ['J004']]);
  assert.ok(!Object.hasOwn(snapshot().paths[0].stages[0], 'ref'));
  assert.deepEqual(snapshot().plans, plans);
  assert.equal(snapshot().judgments.length, 2);
  ctx.delJ(4);
  assert.deepEqual(snapshot().paths[0].stages.map(s => s.judgment_ids), [['J005'], []]);
  assert.equal(snapshot().paths[0].stages[1].ref, undefined);
  ctx.delJ(3);
  assert.deepEqual(snapshot().paths[0].stages.map(s => s.judgment_ids), [[], []]);
  assert.deepEqual(snapshot().plans, plans);
});

test('task evidence never includes excluded rubric content and keeps non-judgment references separate', () => {
  const { ctx, route, snapshot, input } = workbench({
    pathway: {
      id: 'P', stages: [{ id: 'A', plans: [] }, { id: 'B', ref: 'F001', plans: [] }],
      stageLinks: [], relations: [], network: { entry: '', nodes: [] }
    }
  });
  for (const text of ['结论一', '仅用于分析 F002']) {
    ctx.createJudgment();
    ctx.window.annotationEditor.state.judgments.at(-1).text = text;
  }
  vm.runInContext("facts.push({id:'F002', text:'context', report_usage:'analysis_only'})", ctx);
  ctx.changeStageJudgment('P', 'A', 'J004');
  assert.deepEqual(snapshot().paths[0].stages.map(s => s.judgment_ids), [['J004'], []]);
  ctx.changeStageJudgment('P', 'A', 'J005');
  ctx.changeStageJudgment('P', 'B', 'J004');
  assert.deepEqual(snapshot().paths[0].stages[0].judgment_ids, ['J004', 'J005']);
  assert.deepEqual(input().paths[0].stages[0].judgment_ids, ['J004']);
  assert.equal(route.stages[1].ref, 'F001');
  ctx.delJ(3);
  assert.deepEqual(snapshot().paths[0].stages.map(s => s.ref), [undefined, 'F001']);
  assert.deepEqual(snapshot().paths[0].stages.map(s => s.judgment_ids), [['J005'], []]);
});

test('手填序号控制先后和并行，同号不合并，删行不改写其他行的序号', () => {
  const { ctx, route, snapshot, input } = workbench();
  route.stages.push({ id: 'C', plans: [] }, { id: 'D', plans: [] });
  assert.equal(ctx.changeTreatmentOrder('PH3', '2'),true);
  for (const data of [snapshot(), input()]) {
    assert.deepEqual(data.paths[0].stages.map(s => s.order), [1, 2, 2, 4]);
    assert.deepEqual(data.treatment_stages.map(s => [s.order,s.tasks.length]), [[1,1],[2,1],[2,1],[4,1]]);
    assert.deepEqual(data.paths[0].stage_relations.map(e=>[e.from,e.to]), [['A','B'],['A','C'],['B','D'],['C','D']]);
  }
  ctx.confirm = () => true;
  ctx.pathStageDel('P', 'A');
  const after = snapshot().paths[0];
  assert.deepEqual(after.stages.map(s => s.order), [2, 2, 4]);
  assert.ok(after.stages.slice(0, 2).every(s => s.parallel_start));
  assert.deepEqual(after.stages[0].plan_ids, ['P003']);
  assert.equal(after.stages[2].join, 'all');
  ctx.pathStageDel('P', 'B');
  assert.deepEqual(snapshot().paths[0].stages.map(s => s.order), [2, 4]);
  assert.ok(snapshot().paths[0].stages.every(s => !s.join && !s.parallel_start));
});

test('阶段按正整数执行，允许跳号、并行、拆开并行和撤销，关联内容不跟着换行', () => {
  const {ctx,route,snapshot}=workbench({cancer:'乳腺癌',scenario:'初诊评估'});
  const before=snapshot();
  for(const invalid of ['','0','-1','1.2','1e3','x','9007199254740992']){
    assert.equal(ctx.changeTreatmentOrder('PH1',invalid),false);
    assert.deepEqual(snapshot(),before);
  }
  assert.equal(ctx.changeTreatmentOrder('PH1','12'),true);
  const sorted=snapshot();
  assert.deepEqual(sorted.treatment_stages.map(s=>[s.id,s.order]),[['PH2',2],['PH1',12]]);
  assert.deepEqual(sorted.paths[0].stages.map(s=>[s.id,s.order,s.plan_ids]),[['B',2,['P003']],['A',12,['P001','P002']]]);
  assert.equal(ctx.changeTreatmentOrder('PH2','12'),true);
  assert.deepEqual(snapshot().paths[0].stage_relations,[]);
  assert.ok(route.stages.every(s=>s.parallelStart));
  assert.match(ctx.alignTaskConnections(ctx.treatmentLocations(),'P','A',[{type:'序贯',to:'B'}]),/相同序号/);
  const saved=JSON.parse(ctx.captureDraft());
  assert.ok(validDraft(saved));
  const copy=workbench();
  copy.ctx.restoreDraft(saved);
  assert.deepEqual(copy.snapshot(),snapshot());
  ctx.undoTreatmentOrder();
  assert.deepEqual(snapshot(),sorted);
  assert.ok(copy.ctx.changeTreatmentOrder('PH2','2'));
  assert.deepEqual(copy.snapshot(),sorted);
  copy.ctx.addTreatmentStage();
  assert.deepEqual(copy.snapshot().treatment_stages.map(s=>s.order),[2,12,13]);
});

test('cancelling stage deletion preserves the path and its unsaved branch', () => {
  const { ctx, route, snapshot } = workbench();
  route.stages[0].name = '初始治疗决策';
  ctx.linkStageGap(...key);
  typeCondition(ctx, 'pending edit');
  const before = snapshot();
  const requests = [];
  ctx.confirm = message => { requests.push(message); return false; };
  ctx.pathStageDel('P', 'missing');
  ctx.pathStageDel('P', 'A');
  assert.equal(requests.length, 1);
  assert.match(requests[0], /初始治疗决策/);
  assert.deepEqual(snapshot(), before);
  ctx.closeGapBranch();
  assert.equal(snapshot().paths[0].stages[0].decisions[0].branches[0].condition, 'pending edit');
});

test('deleting a stage drops only relations losing their last location and preserves other plans', () => {
  const { ctx, route, snapshot, input } = workbench();
  route.stages[1].plans.push('P001');
  route.relations.push(
    { id: 'RL001', stage_id: 'B', plan_ids: ['P001', 'P003'], type: 'sequential' },
    { id: 'RL002', stage_id: 'A', plan_ids: ['P001', 'P002'], type: 'alternative' }
  );
  const plans = snapshot().plans;
  ctx.confirm = () => true;
  ctx.pathStageDel('P', 'A');
  assert.deepEqual(snapshot().plans, plans);
  assert.deepEqual(snapshot().paths[0].relations.map(r => r.id), ['RL001']);
  assert.deepEqual(input().paths[0].relations.map(r => r.id), ['RL001']);
  assert.equal(ctx.relNextId(route), 'RL003');
  ctx.pathStageDelRef('P', 'B', 'P003');
  assert.deepEqual(snapshot().paths[0].relations, []);
  assert.deepEqual(input().paths[0].relations, []);
});

test('branch-only plan references provide a location until the last branch is removed', () => {
  const { ctx, route, snapshot } = workbench();
  ctx.linkStageGap('P', 'B', 'M001');
  ctx.gapCondSet('P', 'B', 'M001', 'B1', 0, 0, 'value', 'ready');
  ctx.branchPlanAction('P', 'B', 'M001', 'B1', 'link', 'P001');
  ctx.branchPlanAction('P', 'B', 'M001', 'B1', 'link', 'P002');
  ctx.closeGapBranch();
  route.relations.push({ id: 'RL001', stage_id: 'B', missing_id: 'M001', outcome_id: 'B1',
    plan_ids: ['P001', 'P002'], type: 'alternative' });
  ctx.confirm = () => true;
  ctx.pathStageDel('P', 'A');
  assert.equal(snapshot().paths[0].relations.length, 1);
  ctx.removeGapBranch('P', 'B', 'M001', 'B1');
  assert.deepEqual(snapshot().paths[0].relations, []);
});

test('network decision nodes do not export draft edges or temporary plan targets', () => {
  const { ctx, route, snapshot, input } = workbench();
  route.network = { entry: 'N01', seq: 1, nodes: [{ id: 'N01', type: '决策点', stage: 'A', edges: [] }] };
  const saved = snapshot(), request = input();
  ctx.editNodeBranches('N01', true);
  ctx.chooseBranchPlan('N01', 0, 'P003');
  ctx.saveNodeBranches('N01');
  assert.deepEqual(snapshot(), saved);
  ctx.netSetRule('N01', 0, 0, 0, 'value', 'ready');
  assert.deepEqual(snapshot(), saved);
  assert.deepEqual(input(), request);
  ctx.saveNodeBranches('N01');
  const network = snapshot().paths[0].network;
  assert.equal(network.nodes.length, 2);
  assert.equal(network.nodes[0].edges[0].to, network.nodes[1].id);
  assert.equal(network.nodes[1].plan_id, 'P003');

  // Two outcomes enable batch editing. A new draft can occupy a saved row's index.
  ctx.editNodeBranches('N01', true);
  ctx.chooseBranchPlan('N01', 1, 'P002');
  ctx.netSetRule('N01', 1, 0, 0, 'value', 'other');
  ctx.saveNodeBranches('N01');
  const beforeBatch = snapshot().paths[0].network;
  assert.equal(beforeBatch.nodes[0].edges.length, 2);
  ctx.editNodeBranches('N01');
  ctx.removeNodeBranch('N01', 0);
  ctx.editNodeBranches('N01', true);
  ctx.removeNodeBranch('N01', 1);
  assert.deepEqual(snapshot().paths[0].network, beforeBatch);
});
