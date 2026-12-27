const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const model = vm.createContext({
  structuredClone, state: { paths: [] }, stageRelationDrafts: new WeakMap(),
  render() {}, toast(message) { model.message = message; }
});
for (const file of ['stage-relations.js', 'stage-move.js', '../src/engine/treatment.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../path', file), 'utf8'), model);
}
const edge = (from, to, extra) => ({ from, to, type: '序贯', ...extra });
const fixture = (ids, links) => ({ id: 'path', stages: ids.split('').map(id => ({ id, name: id })), stageLinks: links });
const peers = () => fixture('ABCD', ['B', 'C', 'D'].map(id => edge('A', id, { parallel: true })));
const chain = () => fixture('ABCD', [edge('A', 'B'), edge('B', 'C'), edge('C', 'D')]);
const structure = p => model.stageListStructure(p, model.stageConnections(p));
const edges = p => Array.from(model.stageConnections(p), l => l.from + '>' + l.to).sort();
const phaseIds = layout => Array.from(layout.phases, phase => Array.from(phase, s => s.id).join(''));
const groupedIds = p => Array.from(structure(p).numbered, group => Array.from(group, s => s.id).join(''));
// Exercise the same numbered layout as the workbench, including its undo and conflict checks.
function setNumber(p, id, value) {
  if (model.state.paths[0] !== p) {
    model.state.paths = [p];
    delete model.state.treatmentStages;
  }
  const phase = model.treatmentStages().find(g => g.tasks[0].sid === id);
  model.message = '';
  return model.changeTreatmentOrder(phase.id, value);
}
function numberStage(p, id, value) {
  assert.ok(setNumber(p, id, value), model.message);
}
function order(p) {
  assert.equal(model.state.paths[0], p);
  return Array.from(model.treatmentStages(), g => [g.tasks[0].sid, g.order]);
}

test('editing a number groups peers, joins the next stage and fully restores the old order on undo', () => {
  const p = chain();
  const branch = [{ missing_id: 'M1', branches: [{ plan_ids: ['P2'] }] }];
  p.stages[2].missingLinks = branch;
  const original = JSON.stringify(p);
  numberStage(p, 'C', '2');
  assert.deepEqual(groupedIds(p), ['A', 'BC', 'D']);
  assert.deepEqual(Array.from(structure(p).numbers.values()), [1, 2, 2, 3]);
  assert.deepEqual(edges(p), ['A>B', 'A>C', 'B>D', 'C>D']);
  assert.deepEqual(Array.from(p.stageLinks.filter(r => r.parallel), r => r.to).sort(), ['B', 'C']);
  assert.equal(p.stages.at(-1).join, 'all');
  assert.equal(p.stages[2].missingLinks, branch);
  assert.equal(model.stageRelationSummary(p, p.stages[1], model.stageConnections(p)), '');
  assert.equal(model.stageLinkNotes(p, p.stages[1], model.stageConnections(p)), '');
  assert.ok(model.canUndoTreatmentOrder());
  model.undoTreatmentOrder();
  assert.equal(JSON.stringify(p), original);
});

test('numbering two consecutive peer groups supports regrouping and nonconsecutive numbers', () => {
  const p = chain();
  numberStage(p, 'B', 1);
  numberStage(p, 'D', 3);
  assert.deepEqual(groupedIds(p), ['AB', 'CD']);
  assert.deepEqual(edges(p), ['A>C', 'A>D', 'B>C', 'B>D']);
  assert.ok(p.stages.slice(0, 2).every(s => s.parallelStart));
  assert.ok(p.stageLinks.every(r => r.parallel));
  numberStage(p, 'C', 99);
  assert.deepEqual(groupedIds(p), ['AB', 'D', 'C']);
  assert.deepEqual(edges(p), ['A>D', 'B>D', 'D>C']);
  assert.deepEqual(order(p), [['A',1],['B',1],['D',3],['C',99]]);
  numberStage(p, 'D', 1);
  assert.deepEqual(order(p), [['A',1],['B',1],['D',1],['C',99]]);
  assert.deepEqual(edges(p), ['A>C', 'B>C', 'D>C']);
});

test('invalid numbers, a protected interval and an unrelated condition never erase annotations', () => {
  const p = chain();
  const first = p.stageLinks[0];
  first.timing = '一周';
  p.stageLinks.push(edge('D', 'A', { type: '返回复评' }));
  const original = JSON.stringify(p);
  for (const bad of ['', '0', '-1', '1.5', '3e1', 'abc', '99999999999999999']) {
    assert.equal(setNumber(p, 'C', bad), false);
    assert.match(model.message, /正整数/);
  }
  assert.equal(setNumber(p, 'B', 1), false);
  assert.match(model.message, /连接冲突/);
  assert.equal(JSON.stringify(p), original);
  first.type = '条件分支';
  first.stageCriterion = '合成条件';
  assert.equal(setNumber(p, 'B', 1), false);
  assert.match(model.message, /分支/);
  numberStage(p, 'D', 3);
  assert.deepEqual(order(p), [['A',1],['B',2],['C',3],['D',3]]);
  assert.equal(p.stageLinks[0], first);
  assert.equal(first.timing, '一周');
  assert.deepEqual(edges(p), ['A>B', 'B>C', 'D>A']);
});

test('draft stages can be numbered without an existing connection or empty slots', () => {
  const p = fixture('ABCD', []);
  assert.deepEqual(groupedIds(p), ['A', 'B', 'C', 'D']);
  numberStage(p, 'C', 2);
  assert.deepEqual(groupedIds(p), ['A', 'BC', 'D']);
  numberStage(p, 'C', 1);
  assert.deepEqual(groupedIds(p), ['AC', 'B', 'D']);
  numberStage(p, 'A', 88);
  assert.deepEqual(groupedIds(p), ['C', 'B', 'D', 'A']);
});

function outline(p) {
  const links = model.stageConnections(p);
  return Array.from(model.stageBranchRows(model.stageListStructure(p, links), links), ({ stage, depth }) => [stage.id, depth]);
}

test('nested branches follow their owner and joins return to the common branch', () => {
  const p = fixture('ABCDEFGHI', [
    edge('A', 'B', { parallel: true }), edge('A', 'C', { parallel: true }),
    edge('B', 'D', { type: '条件分支' }), edge('B', 'E', { type: '条件分支' }),
    edge('D', 'F'), edge('E', 'F'), edge('F', 'G'), edge('C', 'G'),
    edge('G', 'H'), edge('H', 'A', { type: '返回复评' })
  ]);
  const before = JSON.stringify(p);
  assert.deepEqual(outline(p), [
    ['A', 0], ['B', 1], ['D', 2], ['E', 2], ['F', 1], ['C', 1], ['G', 0], ['H', 0], ['I', 0]
  ]);
  assert.equal(JSON.stringify(p), before);
});

test('a single conditional prerequisite stays on the main line while multi-result branches indent once', () => {
  const linear = fixture('ABC', [edge('A', 'B', { type: '条件分支', stageCriterion: '肾功能达标' }), edge('B', 'C')]);
  assert.deepEqual(outline(linear), [['A', 0], ['B', 0], ['C', 0]]);
  const p = fixture('ABC', [edge('A', 'B', { type: '条件分支' }), edge('A', 'B', { type: '条件分支' }), edge('B', 'C')]);
  assert.deepEqual(outline(p), [['A', 0], ['B', 1], ['C', 1]]);
});

test('parallel directions share one phase in display order; a join follows its latest predecessor', () => {
  const p = fixture('ACBDEFG', [
    ...['B', 'C', 'D', 'E'].map(id => edge('A', id, { parallel: true })),
    edge('B', 'F'), edge('B', 'F'), edge('C', 'G'), edge('F', 'G'),
    edge('G', 'A', { type: '返回复评' })
  ]);
  const original = JSON.stringify(p), layout = structure(p);
  assert.deepEqual(phaseIds(layout), ['A', 'CBDE', 'F', 'G']);
  assert.deepEqual(Array.from(layout.peerPhaseMembers), ['C', 'B', 'D', 'E']);
  assert.equal(JSON.stringify(p), original);
});

test('unconnected drafts and a forward cycle stay editable without a phase number', () => {
  const p = fixture('ABCDEFG', [edge('A', 'B'), edge('C', 'D'), edge('D', 'C'), edge('D', 'E')]);
  const layout = structure(p);
  assert.deepEqual(phaseIds(layout), ['A', 'B']);
  assert.deepEqual(Array.from(layout.pending, s => s.id), ['C', 'D', 'E', 'F', 'G']);
  assert.deepEqual(phaseIds(structure(fixture('AB', []))), ['A']);
});

test('peers retain their current relative order when an earlier stage rejoins them', () => {
  const p = peers();
  numberStage(p, 'B', 12);
  assert.deepEqual(order(p), [['A',1],['C',2],['D',2],['B',12]]);
  numberStage(p, 'B', 2);
  assert.deepEqual(order(p), [['A',1],['C',2],['D',2],['B',2]]);
  assert.deepEqual(edges(p), ['A>B','A>C','A>D']);
});

test('changing a number preserves referenced stage objects and replaces only affected edges', () => {
  const p = chain();
  const b = p.stages[1], unchanged = p.stageLinks[2];
  numberStage(p, 'B', 10);
  assert.equal(p.stages.at(-1), b);
  assert.deepEqual(edges(p), ['A>C','C>D','D>B']);
  assert.ok(p.stageLinks.includes(unchanged));
});

test('renumbering protects native conditions and local plan choices through undo', () => {
  const p = fixture('ABCD', []);
  const requirement = { type: '条件分支', to: 'b', stageCriterion: '资料齐备', timing: '两周', basis: '依据甲' };
  const choice = { type: '条件分支', to: 'plan', groups: [{ rules: [] }] };
  p.network = { entry: 'a', nodes: [
    { id: 'a', stage: 'A', edges: [requirement] },
    { id: 'b', stage: 'B', edges: [choice] },
    { id: 'plan', stage: 'B', plan: 'P001', edges: [] }
  ] };
  assert.equal(setNumber(p, 'B', 1), false);
  numberStage(p, 'B', 12);
  assert.equal(p.network.nodes[0].edges[0], requirement);
  p.stages.find(s => s.id === 'B').name = '新阶段名';
  assert.ok(model.canUndoTreatmentOrder());
  model.undoTreatmentOrder();
  assert.equal(p.network.nodes[0].edges[0], requirement);
  assert.equal(p.network.nodes[1].edges[0], choice);
  assert.equal(p.stages[1].name, '新阶段名');
  numberStage(p, 'B', 12);
  requirement.timing = '一周';
  assert.equal(model.canUndoTreatmentOrder(), false);
});

test('top-level parallel stages stay independent after a change and undo', () => {
  const p = {
    id: 'path',
    stages: ['A', 'B', 'C'].map(id => ({ id, name: id, parallelStart: true })),
    stageLinks: []
  };
  assert.deepEqual(phaseIds(structure(p)), ['ABC']);
  assert.deepEqual(Array.from(structure(p).peerPhaseMembers), ['A', 'B', 'C']);
  assert.equal(model.stageLinkNotes(p, p.stages[0], [], structure(p)), '');

  numberStage(p, 'A', 2);
  assert.deepEqual(order(p), [['B',1],['C',1],['A',2]]);
  assert.deepEqual(edges(p), ['B>A','C>A']);
  assert.ok(model.canUndoTreatmentOrder());
  model.undoTreatmentOrder();
  assert.deepEqual(order(p), [['A',1],['B',1],['C',1]]);
  assert.deepEqual(edges(p), []);
});
