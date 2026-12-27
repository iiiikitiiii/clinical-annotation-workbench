'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { validDraft, createDraftHandler, PREFIX } = require('../server/drafts.cjs');
const { createIntranet } = require('../server/intranet.cjs');
const { intranetFixture } = require('./draft-fixture.cjs');

const project = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(project, file), 'utf8');
const compile = async () => (await import('../scripts/cases.mjs')).compileSimulation(project);

test('示例用事实编号追溯既往治疗，判断依据和方案依据只收录可定位的外部参考资料', async () => {
  const { annotations: a } = (await compile()).details.seed;
  const history = a.judgments.find(j => j.id === 'J002');
  assert.ok(history.facts.length);
  assert.equal(history.basis, undefined);
  assert.equal(history.additionalBases, undefined);
  assert.match(a.judgments[0].basis.name, /AJCC/);
  for (const row of [...a.judgments, ...a.missingInformation, ...a.plans]) {
    for (const { basis } of [row, ...row.additionalBases ?? []]) {
      if (!basis) continue;
      assert.ok(basis.name && basis.location);
      assert.doesNotMatch(basis.name + basis.location, /本例|病历|会诊记录|SRC-\d+/);
      assert.ok(['guideline', 'standard', 'consensus', 'research', 'trial', 'other'].includes(basis.type));
    }
  }
});

test('模拟练习入口只嵌入虚构 HTML，20 条事实逐条匹配原文和评估时间', async () => {
  const { offlinePage } = await import('../scripts/cases.mjs');
  const item = await compile();
  const html = offlinePage(project, [item]);
  const payload = JSON.parse(html.match(/<script type="application\/json" id="offline-data">([^<]+)<\/script>/)[1]);
  assert.deepEqual(payload.catalog, [{ id: 'sim-bc01', source: 'sim-bc01', example: true, simulated: true, count: 7 }]);
  assert.deepEqual(Object.keys(payload.cases), ['sim-bc01']);
  const { reports, seed } = payload.cases['sim-bc01'];
  assert.equal(reports.length, 7);
  for (const r of reports) {
    assert.match(r.html, /AI 模拟病例/);
    assert.ok(r.date && r.date <= seed.visitDate);
  }
  assert.equal(seed.facts.length, 20);
  for (const [i, f] of seed.facts.entries()) {
    const report = reports.find(r => r.id === f.reportId);
    assert.equal(f.id, 'F' + String(i + 1).padStart(3, '0'));
    assert.equal(f.src, report.title);
    assert.ok(report.html.includes(f.verbatim));
    assert.equal(f.action, 'pending');
  }
  assert.equal(seed.facts.find(f => f.id === 'F019').status, 'pending_result');
  assert.equal(seed.facts.find(f => f.id === 'F020').status, 'not_done');
});

test('当前编辑器能导出并恢复模拟示例的分期、结论、待评估项及三类组内方案关系', async () => {
  const { entry, details } = await compile();
  const ctx = vm.createContext({
    structuredClone,
    workbenchCase: { ...entry, ...details.seed, reports: details.reports },
    window: { addEventListener() {} },
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null },
  });
  for (const file of JSON.parse(read('src/engine/files.json'))) vm.runInContext(read(file), ctx, { filename: file });
  const { state } = ctx.window.annotationEditor;
  const exportJSON = () => JSON.parse(JSON.stringify(ctx.caseAnnotations()));
  const result = exportJSON();
  assert.equal(result.simulated, true);
  assert.equal(result.case_id, 'sim-bc01');
  assert.equal(result.judgments.length, 6);
  assert.ok(state.judgments.every(j => ctx.jDone(j)));
  assert.deepEqual(result.judgments.slice(0, 3).map(j => j.category), ['目前诊断', '前序治疗', '下一治疗阶段']);
  assert.match(result.judgments[0].text, /cT2N0M0.*ypT1cN0\(sn\)/);
  assert.deepEqual(new Set(result.judgments.map(j => j.certainty)), new Set(['明确', '倾向', '暂无法判断']));
  for (const j of result.judgments) assert.ok(j.fact_ids.every(id => result.facts.some(f => f.id === id)));
  assert.ok(result.judgments.find(j => j.id === 'J006').fact_ids.includes('F019'));
  assert.deepEqual(result.missing_information.map(m => m.id), ['M001', 'M002', 'M003']);
  assert.deepEqual(result.existing_issues[0].plan_ids, ['P007']);
  assert.deepEqual(result.treatment_stages.map(s => s.tasks.length), [1, 1, 1, 1]);
  assert.deepEqual(result.treatment_stages.map(s => s.order), [1, 1, 1, 2]);
  const route = result.paths[0];
  assert.deepEqual(route.stages.map(s => s.order), [1, 1, 1, 2]);
  assert.deepEqual(route.stages.map(s => s.decision_mode), ['方案明确', '条件分支', '方向未定', '方案明确']);
  const task = route.stages.find(s => s.id === 'PT001-S2');
  assert.ok(task.judgment_ids.includes('J006'));
  assert.equal(task.decisions[0].missing_id, 'M001');
  assert.deepEqual(task.plan_ids, []);
  assert.deepEqual(task.decisions[0].branches.map(b => b.plan_ids), [['P003', 'P004'], ['P005', 'P006']]);
  assert.deepEqual(route.stages[2].decisions, [{ missing_id: 'M002', branches: [] }, { missing_id: 'M003', branches: [] }]);
  assert.deepEqual(route.relations.map(r => r.type), ['sequential', 'concurrent', 'alternative']);
  for (const rel of route.relations) {
    assert.deepEqual(Array.from(ctx.groupOwner(state.paths[0], rel).ids), rel.plan_ids);
  }
  assert.equal(result.plans.length, 7);
  assert.deepEqual([...ctx.treatmentPlanIds()].sort(), result.plans.map(p => p.id));
  assert.ok(result.plans.slice(0, 6).every(p => p.tier === p.evidence && p.basis.level && p.basis.location));
  assert.equal(result.plans[6].tier, undefined);
  const draft = JSON.parse(ctx.captureDraft());
  assert.ok(validDraft(draft));
  ctx.restoreDraft(draft);
  assert.deepEqual(exportJSON(), result);
});

test('内网只为约定编号提供模拟资料，模拟病例没有共享草稿读写入口', async t => {
  const { entry, details, docs } = await compile();
  const site = intranetFixture();
  t.after(site.cleanup);
  const catalogFile = path.join(site.root, 'catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  const folder = path.join(site.root, 'cases', entry.source);
  fs.mkdirSync(folder);
  for (const doc of docs) fs.writeFileSync(path.join(folder, doc.id + '.html'), doc.bytes);
  fs.writeFileSync(path.join(site.root, 'metadata', entry.source + '.json'), JSON.stringify(details));
  fs.writeFileSync(catalogFile, JSON.stringify([...catalog, entry]));
  assert.equal(createIntranet(site).reports, 9);
  const handler = createDraftHandler(site);
  for (const method of ['GET', 'PUT']) {
    let code;
    await handler({ method, url: PREFIX + entry.id, headers: { 'x-annotation-draft': '1' } },
      { writeHead(status) { code = status; }, end() {} });
    assert.equal(code, 404);
  }
  assert.deepEqual(fs.readdirSync(site.directory), []);
  fs.writeFileSync(catalogFile, JSON.stringify([{ ...catalog[0], simulated: true }]));
  assert.throws(() => createIntranet(site), /病例编号/);
});

test('独立演示仅加载三份虚拟材料，两份练习不含已填结论、方案或草稿', async () => {
  const { demoCases } = await import('../scripts/demo.mjs');
  const examples = demoCases();
  assert.deepEqual(examples.map(({entry}) => entry.id), ['sim-bc01','sim-bc02','sim-bc03']);
  assert.deepEqual(examples.map(({docs}) => docs.length), [7,3,3]);
  for (const { entry, details, docs } of examples) {
    assert.equal(entry.simulated, true);
    assert.equal(entry.source, details.id);
    assert.equal(entry.count, docs.length);
    assert.equal(Object.hasOwn(details, 'draft'), false);
    assert.ok(docs.every(doc => doc.html.includes('AI 模拟病例')));
    if (entry.id === 'sim-bc01') continue;
    assert.equal(entry.example, false);
    assert.equal(Object.hasOwn(details, 'seed'), false);
    assert.equal(details.extractedFacts.length, entry.id === 'sim-bc02' ? 9 : 11);
    assert.deepEqual(new Set(details.extractedFacts.map(f => f.status)), new Set(['confirmed','not_done','pending_result']));
    for (const fact of details.extractedFacts) {
      const doc = docs.find(d => d.id === fact.reportId);
      assert.ok(doc.html.includes(fact.verbatim));
      assert.equal(Object.hasOwn(fact, 'action'), false);
    }
  }
});
