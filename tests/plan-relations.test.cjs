const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const model = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../path/plan-relations.js'), 'utf8'), model);

test('only current scoped groups and safety pairs can be displayed', () => {
  assert.throws(() => model.planRelationMeta('exclusive'), /未知方案关系/);
  assert.throws(() => model.planRelationMeta('branch'), /未知方案关系/);
  assert.throws(() => model.planMembers({ type: 'alternative', from: 'P001', to: 'P002' }), /缺少/);
  assert.deepEqual([...model.planMembers({ type: 'contraindicated', safety: true, from: 'P001', to: 'P002' })], ['P001', 'P002']);
});

test('duplicate combinations and cycles are checked within a decision, safety across decisions', () => {
  const relation = { id: 'RL001', stage_id: 'S1', type: 'alternative', plan_ids: ['P001', 'P002'] };
  const reversed = { ...relation, plan_ids: ['P002', 'P001'] };
  assert.match(model.groupConflict([relation], reversed), /相同关系/);
  assert.equal(model.groupConflict([relation], { ...reversed, stage_id: 'S2' }), '');
  assert.match(model.groupConflict([{ ...relation, type: 'sequential' }], { ...reversed, type: 'sequential' }), /循环/);
  const safety = { id: 'RL002', type: 'contraindicated', safety: true, from: 'P002', to: 'P001' };
  assert.match(model.groupConflict([safety], { ...relation, type: 'concurrent' }), /冲突/);
});

test('groupPlansByPathStage groups plans by active path stage order and appends unassigned plans', () => {
  const pathObj = { id: 'PT000' };
  const route = {
    rows: [
      { stage: { id: 'T1', name: '核对资料' } },
      { stage: { id: 'T2', name: '系统治疗分支' } },
      { stage: { id: 'T3', name: '颅内病灶分支' } }
    ],
    planIds: new Map([
      ['T1', new Set()],
      ['T2', new Set(['P001', 'P002'])],
      ['T3', new Set(['P003'])]
    ])
  };
  const plans = [
    { id: 'P001', text: '联合' },
    { id: 'P002', text: '减强度' },
    { id: 'P003', text: '颅内放疗' },
    { id: 'P004', text: '未分配方案' }
  ];

  const groups = model.groupPlansByPathStage(pathObj, route, plans);
  assert.deepEqual(
    Array.from(groups, g => [g.label, Array.from(g.plans, p => p.id)]),
    [
      ['系统治疗分支', ['P001', 'P002']],
      ['颅内病灶分支', ['P003']],
      ['其他方案', ['P004']]
    ]
  );
});

test('branch condition helpers distinguish simple conditions and reject empty or waiting-for-result branches', () => {
  const simpleEdge = {
    type: '条件分支',
    to: 'N06',
    groups: [[{ field: 'field:评估结论', op: '等于', value: '支持联合治疗', neg: false }]]
  };
  const complexEdge = {
    type: '条件分支',
    to: 'N06',
    groups: [[
      { field: 'field:评估结论', op: '等于', value: 'A', neg: false },
      { field: 'field:耐受性', op: '等于', value: 'B', neg: false }
    ]]
  };
  const isWaiting = v => /待回|未回/.test(v);
  const hasSource = f => Boolean(f);

  assert.equal(model.isSimpleBranchCondition(simpleEdge), true);
  assert.equal(model.isSimpleBranchCondition(complexEdge), false);
  assert.equal(model.validateBranchEdge(simpleEdge, true, isWaiting, hasSource), '');
  assert.match(model.validateBranchEdge(simpleEdge, false, isWaiting, hasSource), /方案/);
  assert.match(
    model.validateBranchEdge(
      { type: '条件分支', to: 'N06', stageCriterion: '结果待回' },
      true,
      isWaiting,
      hasSource
    ),
    /结果待回/
  );
  assert.match(
    model.validateBranchEdge(
      { type: '条件分支', to: 'N06', groups: [[{ field: 'field:评估结论', op: '等于', value: '', neg: false }]] },
      true,
      isWaiting,
      hasSource
    ),
    /有效的分支条件/
  );
});
