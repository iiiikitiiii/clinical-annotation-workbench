const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const model = vm.createContext({ structuredClone, esc: s => String(s ?? '') });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../path/stage-relations.js'), 'utf8'), model);

function fixture() {
  return { stages: ['A', 'B', 'C', 'D'].map(id => ({ id, name: id })), stageLinks: [] };
}

test('template intervals belong to the corresponding connection', () => {
  const p = fixture();
  delete p.stageLinks;
  p.stages[0].gap = '两周';
  model.initializeStageLinks(p);
  assert.equal(p.stageLinks[0].timing, '两周');
  p.stages.push({ id: 'E' });
  model.initializeStageLinks(p);
  assert.equal(p.stageLinks.length, 3);
  assert.ok(p.stageLinks.every((r,i) => r.from === p.stages[i].id && r.to === p.stages[i+1].id));
});

test('retargeting a conditional node connection preserves the requirement, interval and basis', () => {
  const p = fixture();
  const local = { type: '序贯', to: 'local' };
  const requirement = { type: '条件分支', to: 'b', timing: '一周', stageCriterion: '资料齐备', basis: '标注依据' };
  p.network = { nodes: [
    { id: 'a', stage: 'A', edges: [local, requirement] },
    { id: 'local', stage: 'A', edges: [] },
    { id: 'b', stage: 'B', edges: [] }
  ] };
  const before = model.stageConnections(p);
  assert.equal(before[0].type, '条件分支');
  model.applyStageRelations(p, p.stages[0], before, [{ ...before[0], to: 'C' }], '');
  const [after] = model.stageConnections(p);
  assert.deepEqual(p.network.nodes[0].edges, [local]);
  assert.equal(after.to, 'C');
  assert.equal(after.type, '条件分支');
  assert.equal(after.criterion, '资料齐备');
  assert.equal(after.timing, '一周');
  assert.equal(after.edge.basis, '标注依据');
});

test('a review may loop back, while parallel stages cannot depend on one another', () => {
  const p = fixture();
  p.stageLinks = [
    { from: 'A', to: 'B', type: '序贯', parallel: true },
    { from: 'A', to: 'C', type: '序贯', parallel: true }
  ];
  const base = model.stageConnections(p);
  function validate(to, type) {
    const row = { from: 'B', to, type, criterion: '', timing: '' };
    return model.relationError(p, [...base, row], [row], 'B');
  }
  assert.match(validate('A', '序贯'), /循环/);
  assert.match(validate('C', '序贯'), /并列/);
  assert.equal(validate('A', '返回复评'), '');
});

test('removal clears obsolete join and parallel settings without counting review links as upstream', () => {
  const p = fixture();
  p.stages[3].join = 'all';
  p.stageLinks = [
    { from: 'A', to: 'C', type: '序贯', parallel: true },
    { from: 'C', to: 'D', type: '序贯' },
    { from: 'B', to: 'D', type: '返回复评' }
  ];
  model.tidyStageGroups(p);
  assert.equal(p.stages[3].join, undefined);
  assert.equal(p.stageLinks[0].parallel, undefined);
});

test('expanded stage panel renders conditional incoming and outgoing criteria when not editing', () => {
  const p = { id: 'PT000', ...fixture() };
  p.stageLinks = [
    { from: 'A', to: 'B', type: '条件分支', stageCriterion: '体能与肾功能复查达标' },
    { from: 'A', to: 'C', type: '序贯', parallel: true }
  ];
  const links = model.stageConnections(p);
  const sourceSummary = model.stageRelationEditor(p, p.stages[0], links);
  const targetSummary = model.stageRelationEditor(p, p.stages[1], links);
  assert.match(sourceSummary, /体能与肾功能复查达标/);
  assert.match(sourceSummary, /条件分支/);
  assert.match(targetSummary, /进入条件/);
  assert.match(targetSummary, /体能与肾功能复查达标/);
});
