import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { standardTypes } from '../src/facts/review';
import type { Fact } from '../src/types';

const entry = pathToFileURL(resolve(import.meta.dirname, '../标注工作台.html')).href;

function initialData(id: string): { facts: Fact[]; scenario: string } {
  const file = resolve(import.meta.dirname, '../data/extractions', id + '.json');
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function snapshot(page: Page) {
  const pending = page.waitForEvent('download');
  await page.locator('.export-json').click();
  const download = await pending;
  const parts: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) parts.push(chunk);
  await download.delete();
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

test('病例切换、来源跳转和标注隔离，返回示例仍能访问原生表格', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.name));
  await page.goto(entry);
  const picker = page.getByLabel('切换病例');
  await expect(picker).toHaveValue('case03');
  await expect(picker.locator('optgroup[label="示例"] option')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '上一例' })).toBeDisabled();
  await expect(page.locator('#caseCancer')).toHaveValue('乳腺癌');
  await expect(page.locator('.visit-date')).toHaveCount(0);
  await expect(page.locator('#evidenceBody article')).toHaveCount(26);
  await expect(page.locator('#evidenceBody iframe[height]').first()).toBeVisible();
  await expect(page.locator('.fact-pool-toggle')).toBeVisible();
  await expect(page.locator('.fact-table tbody tr')).toHaveCount(5);
  await page.getByRole('button', { name: '下一例' }).click();
  await expect(picker).toHaveValue('case04');
  await expect(page.locator('#evidenceBody article')).toHaveCount(9);
  const doc = page.locator('#evidenceBody article').first().frameLocator('iframe');
  await expect(doc.locator('table').first()).toBeVisible();
  expect(await doc.locator('body').evaluate(body =>
    [...body.querySelectorAll('img')].every(img => img.complete && img.naturalWidth > 0))).toBe(true);
  await page.locator('#stepsTop button').nth(1).click();
  await expect(page.locator('.judgment-card')).toHaveCount(3);
  await expect(page.locator('#judgment-J001')).toHaveValue('');
  await expect(page.locator('#jbType-0')).toHaveValue('guideline');
  await expect(page.locator('#jbFields-0 [data-reference-picker]')).toHaveValue('__choose__');
  expect((await snapshot(page)).judgments).toHaveLength(0);
  await page.locator('#stepsTop button').nth(2).click();
  await expect(page.locator('.rx-card')).toHaveCount(0);
  await expect(page.getByRole('group', { name: '乳腺癌模板分类' })).toBeVisible();
  await page.locator('[data-template-group]').first().click();
  await expect(page.locator('.tpl-item:visible').first()).toBeVisible();
  await page.locator('#stepsTop button').first().click();
  await page.locator('#caseCancer').selectOption('胃癌');
  await expect(page.locator('#caseCancer')).toHaveValue('胃癌');
  await page.locator('#caseCancer').selectOption('乳腺癌');
  const count = initialData('case04').facts.length;
  await page.locator('.fact-add').click();
  await expect(page.getByRole('button', { name: '展开抽取事实池' })).toBeVisible();
  await expect(page.locator('#factList')).toBeHidden();
  await page.locator('.fact-table tbody tr').last().locator('[data-fact-field="text"]').fill('合成标注，验证切换保护');
  await page.locator('#addReportSelect').selectOption('SRC-02');
  const second = page.locator('#evidenceBody article').nth(1);
  await expect(second.locator('iframe[height]')).toBeVisible();
  await second.frameLocator('iframe').locator('body').evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && !node.textContent?.trim()) node = walker.nextNode();
    const range = document.createRange();
    range.selectNodeContents(node!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await page.locator('#quoteReportSelection').click();
  const dialogs: string[] = [];
  page.once('dialog', async d => { dialogs.push(d.type()); await d.dismiss(); });
  await page.getByRole('button', { name: '下一例' }).click();
  await expect.poll(() => dialogs).toEqual(['beforeunload']);
  await expect(picker).toHaveValue('case04');
  const saved = await snapshot(page);
  expect(saved.case_id).toBe('case04');
  expect(saved.facts.length).toBe(count + 1);
  expect(saved.facts.at(-1).report_id).toBe('SRC-02');
  expect(saved.facts.at(-1).verbatim.length).toBeGreaterThan(0);
  await picker.selectOption('case17');
  await expect(picker).toHaveValue('case17');
  await expect(page.locator('#evidenceBody article')).toHaveCount(70);
  expect(await page.locator('#evidenceBody iframe').count()).toBeLessThan(70);
  const next = await snapshot(page);
  expect(next.case_id).toBe('case17');
  expect(next.facts.length).toBe(initialData('case17').facts.length);
  expect(next.judgments.length + next.plans.length).toBe(0);
  await page.locator('#reportJumpSelect').selectOption('SRC-70');
  await expect(page.locator('#evidenceBody article').last().locator('iframe[height]')).toBeInViewport();
  await picker.selectOption('02-30');
  await expect(picker).toHaveValue('02-30');
  await expect(page.locator('#case-id')).toHaveText('02-30');
  await expect(page.locator('#evidenceBody article')).toHaveCount(14);
  await expect(page.locator('#evidenceBody iframe').first().contentFrame().locator('table').first()).toBeVisible();
  await expect(page.locator('#caseCancer')).toHaveValue('乳腺癌');
  await expect(page.getByRole('button', { name: '下一例' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('正式病例预填场景与路径，首页导出保留待校验事实和空白方案', async ({ page }) => {
  test.setTimeout(90_000);
  for (const id of ['case03', 'case04', 'case17', 'case23', 'case24', 'case25', 'case38', 'case43', 'case47', 'case48']) {
    const { facts: expected, scenario } = initialData(id);
    await page.goto(entry + '?case=' + id);
    await expect(page.getByLabel('切换病例')).toHaveValue(id);
    await expect(page.getByRole('combobox', { name: '定位事实' }).locator('option')).toHaveCount(expected.length);
    await expect(page.locator('.fact-table .actstat').first()).toHaveText('待校验');
    await page.locator('.fact-table .report-jump').first().click();
    const source = page.locator('.selected-source iframe[height]');
    await expect(source).toBeInViewport();
    await expect.poll(() => source.evaluate(el =>
      (el as HTMLIFrameElement).contentDocument?.defaultView?.CSS.highlights.get('quote')?.size)).toBe(1);
    const saved = await snapshot(page);
    expect(saved.case_id).toBe(id);
    await expect(page.locator('#caseCancer')).toHaveValue('乳腺癌');
    expect(saved.cancer).toBe('乳腺癌');
    expect(saved.judgments.length + saved.plans.length + saved.negative_rubrics.length).toBe(0);
    expect(Boolean(scenario) && saved.scenario === scenario).toBe(true);
    expect(saved.paths).toHaveLength(1);
    const path = saved.paths[0];
    expect(saved.treatment_stages.map((group: { tasks: unknown[] }) => group.tasks)).toEqual(
      path.stages.map((stage: { id: string }) => [{ path_id: path.id, stage_id: stage.id }])
    );
    const valid = await page.evaluate(({ scenario, path }) => {
      const { PATH_TPL, state } = window.annotationEditor;
      const template = PATH_TPL[state.cancer].find(t => t.scenario === scenario);
      return template && path.name === template.name && path.stages.length === template.stages.length &&
        path.stage_relations.length === path.stages.length - 1 && !path.relations.length &&
        template.stages.every((name, i) => {
          const stage = path.stages[i], edge = path.stage_relations[i - 1];
          return name === stage.name && !stage.plan_ids.length && !stage.status &&
            (!i || (edge.from === path.stages[i - 1].id && edge.to === stage.id && edge.type === '序贯'));
        });
    }, { scenario, path });
    expect(valid, id).toBe(true);
    expect(saved.missing_information).toBeUndefined();
    expect(saved.facts.length).toBe(expected.length);
    // 只断言布尔值，失败日志不展开病历文字。
    expect(expected.every((fact, i) => {
      const row = saved.facts[i];
      return row.id === fact.id && row.action === 'pending' && row.status === fact.status &&
        row.report_id === fact.reportId && row.report_section === 0 && row.source &&
        row.verbatim === fact.verbatim && row.text === fact.text && row.type === fact.type &&
        standardTypes.includes(row.type) && row.report_usage === fact.report_usage && !row.original;
    }), id).toBe(true);
    await page.locator('#stepsTop button').nth(1).click();
    await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(1);
    await expect(page.locator('#judgment-J001')).toBeVisible();
    await expect(page.locator('.judgment-card summary.hd .ttl')).toHaveText(['目前诊断', '前序治疗', '下一治疗阶段']);
    await expect(page.locator('.judgment-card select[aria-label="判断类别"]')).toHaveCount(0);
    await page.locator('#stepsTop button').nth(2).click();
    await expect(page.getByLabel('病例治疗场景')).toHaveValue(scenario);
    await expect(page.locator('.pz-stage-title')).toHaveText(path.stages.map((s: { name: string }) => s.name));
    await expect(page.locator('.pz-tab')).toHaveCount(0);
    await expect(page.locator('.pz-editor')).toBeVisible();
    const group = page.locator('[data-template-group="' + scenario + '"]');
    if (await group.count()) await expect(group).toHaveAttribute('aria-pressed', 'true');
    else await expect(page.locator('[data-template-group="全部"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('切换场景只替换原始提纲，保留编辑和手建阶段，切页不重复添加', async ({ page }) => {
  await page.goto(entry + '?case=case03');
  const steps = page.locator('#stepsTop button');
  await steps.nth(2).click();
  const initial = await snapshot(page);
  const settings = page.getByLabel('病例治疗场景');
  const target = await settings.locator('option:enabled').evaluateAll((options, current) =>
    options.map(o => (o as HTMLOptionElement).value).find(value => value !== current)!, initial.scenario);
  await settings.selectOption(target);
  const switched = await snapshot(page);
  expect(switched.scenario).toBe(target);
  expect(switched.paths).toHaveLength(1);
  expect(switched.paths[0].name !== initial.paths[0].name).toBe(true);
  const first = page.locator('.pz-stage').first();
  await first.locator('.pz-stage-toggle').click();
  await first.locator('.pz-stage-name').fill('人工调整');
  await settings.selectOption(initial.scenario);
  await steps.first().click();
  await steps.nth(2).click();
  await expect(page.locator('.pz-tab')).toHaveCount(0);
  await expect(first.locator('.pz-stage-title')).toHaveText('人工调整');
  await page.locator('.pz-stage-add').click();
  const edited = await snapshot(page);
  expect(edited.paths).toHaveLength(1);
  expect(edited.paths[0].stages).toHaveLength(switched.paths[0].stages.length + 1);
  await settings.selectOption(target);
  expect((await snapshot(page)).paths).toEqual(edited.paths);
  for (let i = 0; i < edited.paths[0].stages.length; i++) {
    page.once('dialog', d => d.accept());
    await page.locator('[data-delete-phase]').last().click();
  }
  await steps.first().click();
  await steps.nth(2).click();
  await expect(page.locator('[data-phase-id]')).toHaveCount(0);
  expect((await snapshot(page)).paths[0].stages).toHaveLength(0);
  await page.locator('.pz-stage-add').click();
  await expect(first).toHaveAttribute('data-view', 'pinned');
  await page.reload();
  await steps.nth(2).click();
  expect((await snapshot(page)).paths).toEqual(initial.paths);
});

test('临床结论翻条与可见卡片同步，查看全部及回到列表顶部后仍能连续点下一条', async ({ page, isMobile }) => {
  await page.goto(entry + '?case=case03');
  await page.locator('#stepsTop button').nth(1).click();
  const menu = page.getByLabel('选择标注条目');
  const next = page.getByRole('button', { name: '下一条 →', exact: true });
  const prev = page.getByRole('button', { name: '← 上一条', exact: true });
  const all = page.getByRole('button', { name: '查看全部', exact: true });
  async function clickNext() {
    if (isMobile) await next.tap();
    else await next.click();
  }
  async function returnToCardAndAdvance(id: string) {
    await page.locator('#judgment-J003').click();
    await expect(page.locator('.link-current b')).toHaveText('J003');
    await page.locator('#card-' + id + ' > summary').evaluate(el => el.scrollIntoView({ block: 'start' }));
    // 直接点按钮中心，测试鼠标和触屏都不需要提前悬停、聚焦或点第二次。
    const box = (await next.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (isMobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(page.locator('.judgment-card:visible')).toHaveCount(1);
  }
  async function current(id: string) {
    await expect(menu).toHaveValue('card-' + id);
    await expect(page.locator('.link-current b')).toHaveText(id);
    await expect(page.locator('#card-' + id + ' > summary')).toBeInViewport();
    await expect(page.locator('#judgment-' + id)).toBeVisible();
    await expect(next).toBeEnabled();
  }
  await menu.scrollIntoViewIfNeeded();
  await current('J001');
  await expect(prev).toBeDisabled();
  await expect(all).toBeVisible();
  await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(1);
  await clickNext();
  await current('J002');
  await clickNext();
  await current('J003');
  await all.click();
  await current('J001');
  await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(4);
  await page.getByRole('button', { name: '单条聚焦', exact: true }).click();
  await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(1);
  await current('J001');
  await next.click();
  await current('J002');
  await prev.click();
  await current('J001');
  await next.click();
  await all.click();
  await current('J001');
  await page.locator('#judgment-J002').click();
  await expect(next).toBeInViewport();
  await clickNext();
  await current('J003');
  await all.click();
  await returnToCardAndAdvance('J002');
  await current('J003');
  await all.click();
  await returnToCardAndAdvance('J001');
  await current('J002');
  await next.click();
  await current('J003');
  await all.click();
  await page.locator('#card-J001 > summary').click();
  await expect(page.locator('#judgment-J001')).toBeHidden();
  await clickNext();
  await current('J002');
  await prev.click();
  await current('J001');
  await next.press('Enter');
  await current('J002');
  expect((await snapshot(page)).judgments).toEqual([]);
});

test('默认三项固定结论能分别录入、核对模型建议并导出，自定义从 J004 开始', async ({ page }) => {
  await page.goto(entry + '?case=case03');
  const steps = page.locator('#stepsTop button');
  await steps.nth(1).click();
  const cards = page.locator('.judgment-card');
  await expect(cards.locator('summary.hd .ttl')).toHaveText(['目前诊断', '前序治疗', '下一治疗阶段']);
  await expect(cards.locator('summary.hd .cid')).toHaveText(['J001', 'J002', 'J003']);
  await expect(cards.locator('summary.hd button, select[aria-label="判断类别"]')).toHaveCount(0);
  await page.getByRole('button', { name: '查看全部', exact: true }).click();
  for (const key of ['J001', 'J002', 'J003']) {
    const card = page.locator('#card-' + key);
    await expect(card).toBeVisible();
    await expect(card.locator('#judgment-' + key)).toBeVisible();
    await expect(card.locator('.jf-options')).toHaveCount(1);
    await expect(card.locator('textarea[id^="judgmentReason"]')).toHaveCount(1);
    await expect(card.locator('select[id^="jbType"]')).toHaveValue('guideline');
    await expect(card.locator('.jc-choice')).toHaveCount(3);
  }
  await expect(page.locator('#judgment-stage-J001')).toBeVisible();
  const pathology = page.locator('#judgment-subtype-J001').getByLabel('病理类型');
  await expect(pathology).toHaveValue('浸润性癌（非特殊型）');
  await expect(pathology.locator('option[value="浸润性导管癌"]')).toHaveCount(0);
  expect((await snapshot(page)).judgments).toEqual([]);
  await page.locator('#judgment-J001').fill('合成诊断');
  await page.locator('#judgment-J002').fill('合成治疗一\n合成治疗二');
  await expect(page.locator('.link-current b')).toHaveText('J002');
  await page.locator('#factList [data-fact-id="F001"]').click();
  await page.locator('#judgment-J003').fill('下一阶段待确认');
  await page.locator('#judgmentReason-2').fill('合成理由');
  await page.getByRole('button', { name: '+ 添加临床结论' }).click();
  await expect(page.locator('#judgment-J004')).toBeFocused();
  await expect(page.locator('#gap-category-J004')).toBeVisible();
  await expect(page.getByRole('button', { name: '上移 J004' })).toHaveCount(0);
  await page.locator('#gap-category-J004').selectOption('疗效评估');
  await page.locator('#judgment-J004').fill('合成疗效');
  const result = await snapshot(page);
  expect(result.judgments).toMatchObject([
    { id: 'J001', category: '目前诊断', text: '合成诊断', fact_ids: [], subtype_records: [{ pathology: '浸润性癌（非特殊型）' }] },
    { id: 'J002', category: '前序治疗', text: '合成治疗一\n合成治疗二', fact_ids: ['F001'] },
    { id: 'J003', category: '下一治疗阶段', text: '下一阶段待确认', reason: '合成理由' },
    { id: 'J004', category: '疗效评估', text: '合成疗效' },
  ]);
  await steps.nth(2).click();
  await steps.nth(1).click();
  await expect(cards).toHaveCount(4);
  await page.getByLabel('选择标注条目').selectOption('card-J002');
  await expect(page.locator('#judgment-J002')).toHaveValue('合成治疗一\n合成治疗二');
  await expect(page.locator('#card-J003')).toBeHidden();
  const next = page.getByRole('button', { name: '下一条 →' });
  await next.click();
  await expect(page.locator('#judgment-J003')).toHaveValue('下一阶段待确认');
  await next.click();
  await expect(page.locator('#judgment-J004')).toHaveValue('合成疗效');
  await next.click();
  await expect(page.locator('#pending-items')).toBeVisible();
  await expect(next).toBeDisabled();
  expect((await snapshot(page)).judgments).toEqual(result.judgments);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('固定诊断只回填医生标注或核对的字段，可改写且不串癌种', async ({ page }) => {
  await page.goto(entry + '?case=case03');
  const steps = page.locator('#stepsTop button');
  await steps.nth(1).click();
  const card = page.locator('#card-J001');
  const input = card.locator('#judgment-J001');
  const subtype = card.locator('#judgment-subtype-J001');
  await expect(input).toHaveValue('');
  await expect(card.getByText(/补充诊断|诊断摘要|病灶侧别|组织学分级|当前疾病状态/)).toHaveCount(0);
  const before = await snapshot(page);
  expect(before.judgments).toEqual([]);
  await subtype.getByLabel('分子分型').selectOption('三阴性');
  await expect(input).toHaveValue('分子分型 三阴性');
  await subtype.locator('.clinical-sources summary').click();
  await subtype.getByRole('button', { name: '确认分型预填' }).click();
  await expect(input).toHaveValue(/浸润性癌（非特殊型）.*分子分型 三阴性/);
  const accepted = await snapshot(page);
  expect(accepted.judgments[0].diagnosis_included).toEqual({ stage: false, subtype: true });
  expect(accepted.facts).toEqual(before.facts);
  expect(accepted.judgments[0].fact_ids).toEqual([]);
  await expect(card.locator('.todo-badge')).toBeVisible();
  await steps.nth(0).click();
  await page.locator('#caseCancer').selectOption('胃癌');
  await steps.nth(1).click();
  await expect(input).toHaveValue('');
  expect((await snapshot(page)).judgments).toEqual([]);
  await steps.nth(0).click();
  await page.locator('#caseCancer').selectOption('乳腺癌');
  await steps.nth(1).click();
  await expect(input).toHaveValue(accepted.judgments[0].text);
  await input.fill('合成手写诊断');
  await expect(input).toHaveValue('合成手写诊断');
  expect((await snapshot(page)).judgments[0].text).toBe('合成手写诊断');
  await subtype.getByLabel('病理类型').selectOption('黏液癌');
  await expect(input).toHaveValue('合成手写诊断 · 黏液癌');
  await subtype.getByLabel('病理类型').selectOption('待确认');
  await expect(input).toHaveValue('合成手写诊断');
});

test('自定义组合诊断只允许固定选项，切换类别和页面保留编辑且导出只含当前类别', async ({ page }) => {
  await page.goto(entry + '?case=case47');
  const steps = page.locator('#stepsTop button');
  await steps.nth(1).click();
  await page.getByRole('button', { name: '+ 添加临床结论' }).click();
  const category = page.locator('#gap-category-J004');
  const combined = '诊断、分期、分型';
  const options = await category.locator('option').allTextContents();
  expect(options.filter(x => /诊断|分期|分型/.test(x))).toEqual([combined]);
  const card = page.locator('#card-J004');
  const stage = page.locator('#judgment-stage-J004');
  const subtype = page.locator('#judgment-subtype-J004');
  await expect(stage).toHaveCount(0);
  await category.selectOption(combined);
  await expect(page.locator('#judgment-J004')).toHaveValue('');
  await expect(stage.locator('select')).toHaveCount(5);
  await expect(subtype.locator('select')).toHaveCount(2);
  await expect(page.locator('.clinical-fixed :is(input,textarea,[contenteditable])')).toHaveCount(0);
  await expect(card.locator('.clinical-fixed select option[value="待确认"]')).toHaveCount(7);
  expect(await page.evaluate(() => {
    const positions = ['judgment-J004', 'judgment-stage-J004', 'judgment-subtype-J004', 'gap-category-J004']
      .map(id => document.getElementById(id)!.getBoundingClientRect());
    return positions.every((p, i) => !i || p.top >= positions[i - 1].bottom);
  })).toBe(true);
  expect(await page.evaluate(() => {
    const { data, state } = window.annotationEditor;
    const j = state.judgments[3];
    const selection = j.clinicalByCancer?.[state.cancer];
    return !!data.clinicalDraft && !j.facts.length && (['stage', 'subtype'] as const).every(k =>
      JSON.stringify(selection?.[k]) === JSON.stringify(data.clinicalDraft![k].rows));
  })).toBe(true);
  await expect(card.locator('.clinical-sources')).toHaveCount(2);
  await card.locator('.clinical-sources summary').first().click();
  await expect(card.locator('.clinical-sources[open] div').first()).toBeVisible();
  await page.locator('#judgment-J004').fill('合成诊断');
  const t = stage.getByLabel('T', { exact: true });
  const molecular = subtype.getByLabel('分子分型');
  const pathology = subtype.getByLabel('病理类型');
  await t.selectOption('T1a');
  await molecular.selectOption('三阴性');
  await pathology.selectOption('待确认');
  await category.selectOption('治疗阶段');
  await expect(stage).toHaveCount(0);
  const other = (await snapshot(page)).judgments[0];
  expect(other.stage).toBeUndefined();
  expect(other.subtype).toBeUndefined();
  expect(other.stage_records).toBeUndefined();
  expect(other.subtype_records).toBeUndefined();
  await category.selectOption(combined);
  await steps.nth(2).click();
  await steps.nth(1).click();
  await expect(t).toHaveValue('T1a');
  await expect(molecular).toHaveValue('三阴性');
  await expect(pathology).toHaveValue('待确认');
  await molecular.selectOption('待确认');
  await pathology.selectOption('黏液癌');
  const saved = await snapshot(page);
  expect(saved.judgments).toHaveLength(1);
  expect(saved.judgments[0]).toMatchObject({
    text: '合成诊断', category: combined, stage: 'cT1aN0M0', subtype: '分子分型 待确认，病理类型 黏液癌', fact_ids: [],
    stage_records: [{ type: 'cTNM', t: 'T1a', n: 'N0', m: 'M0', group: '待确认' }],
    subtype_records: [{ molecular: '待确认', pathology: '黏液癌' }],
  });
  await expect(card.locator('.todo-badge')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel('切换病例').selectOption('case48');
  await expect(page.getByLabel('切换病例')).toHaveValue('case48');
  await steps.nth(1).click();
  await page.getByRole('button', { name: '+ 添加临床结论' }).click();
  await category.selectOption(combined);
  await expect(stage.getByLabel('M', { exact: true })).toHaveValue('待确认');
  await expect(t).not.toHaveValue('T1a');
  expect(await page.evaluate(() => {
    const { data, state } = window.annotationEditor;
    const selection = state.judgments[3].clinicalByCancer?.[state.cancer];
    return !!selection && JSON.stringify(selection.stage) === JSON.stringify(data.clinicalDraft?.stage.rows);
  })).toBe(true);
});

test('在窄屏下分开记录多次分期及多种标本，不把 MX 转为 M0', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 820 });
  const stage = page.locator('#judgment-stage-J001');
  const subtype = page.locator('#judgment-subtype-J001');
  for (const id of ['case38', 'case24']) {
    await page.goto(entry + '?case=' + id);
    await page.locator('#stepsTop button').nth(1).click();
    await page.locator('#judgment-J001').fill('合成诊断');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (id === 'case38') {
      await expect(stage.getByLabel('分期类型')).toHaveCount(2);
      await expect(stage.getByLabel('分期类型').first()).toHaveValue('cTNM');
      await expect(stage.getByLabel('分期类型').last()).toHaveValue('pTNM');
      await stage.getByRole('button', { name: '添加分期' }).click();
      await expect(stage.getByLabel('分期类型').last()).toHaveValue('待确认');
      await stage.getByRole('button', { name: '移除第 3 条分期' }).click();
      expect((await snapshot(page)).judgments[0].stage_records.map((r: { m: string }) => r.m)).toEqual(['MX', 'MX']);
    } else {
      await expect(subtype.getByLabel('标本来源').first()).toHaveValue('原发灶');
      await expect(subtype.getByLabel('标本来源').last()).toHaveValue('转移灶');
      await subtype.getByRole('button', { name: '添加标本' }).click();
      await expect(subtype.getByLabel('病理类型').last()).toHaveValue('待确认');
      await subtype.getByRole('button', { name: '移除第 3 条分型' }).click();
      const saved = (await snapshot(page)).judgments[0].subtype_records;
      expect(saved).toHaveLength(2);
      expect(saved[0].molecular !== saved[1].molecular).toBe(true);
    }
  }
});

test('待补充事项只有一个选填框，回车续号，空行跳过，翻条和事实关联互不干扰', async ({ page }) => {
  await page.goto(entry + '?case=case03');
  const steps = page.locator('#stepsTop button');
  await page.locator('.fact-pool-toggle').click();
  await page.locator('#factSearch').fill('F002');
  await steps.nth(1).click();
  await expect(page.locator('#factSearch')).toHaveValue('');
  const first = page.locator('#factList [data-fact-id="F001"]');
  const second = page.locator('#factList [data-fact-id="F002"]');
  await expect(first).toBeVisible();
  await expect(page.locator('#jbType-0')).toHaveValue('guideline');
  await expect(page.locator('#jbBody-0')).toContainText('参考文献或标准');
  await expect(page.locator('#jbBody-0')).toContainText('会诊记录请在「关联事实」中选择');
  await expect(page.locator('#jbType-0 option:is([value="mdt"],[value="experience"])')).toHaveCount(0);
  await expect(page.locator('#card-J001')).toContainText('临床经验');
  expect((await snapshot(page)).judgments).toHaveLength(0);
  await page.locator('#judgment-J001').fill('合成结论');
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#card-J001 .jf-linked .jf-item')).toHaveCount(1);
  await first.click();
  await expect(page.locator('#card-J001 .jf-linked .jf-item')).toHaveCount(0);
  await first.click();
  const nav = page.getByLabel('选择标注条目');
  const gap = page.locator('#card-pending');
  const input = gap.getByRole('textbox', { name: '待补充事项', exact: true });
  await expect(page.locator('#workspace > .review-card > .hd .cid')).toHaveText(['J001', 'J002', 'J003']);
  await expect(nav.locator('option')).toHaveCount(4);
  await expect(nav.locator('option').last()).toContainText('待补充事项（选填）');
  await expect(gap).toBeHidden();
  await page.getByRole('button', { name: '查看全部', exact: true }).click();
  await expect(gap).toBeVisible();
  await input.click();
  await expect(nav).toHaveValue('card-pending');
  await expect(gap.getByText('选填', { exact: true })).toBeVisible();
  await expect(input).toBeEditable();
  await expect(input).toHaveValue('');
  const guidance = await input.getAttribute('placeholder');
  expect(guidance).toContain('每项都要写清缺什么、现有资料为什么不足、会影响哪项决策');
  expect(guidance).toContain('检验检查、用药史、病史等');
  expect(guidance?.split('\n').filter(line => /^\d+、/.test(line))).toEqual([
    expect.stringMatching(/^1、.*检查结果.*报告.*剂量/),
    expect.stringMatching(/^2、.*用药史.*曾化疗.*方案/),
    expect.stringMatching(/^3、.*过敏史.*药物过敏.*避用/),
  ]);
  await expect(gap.locator('#pending-hint')).toBeHidden();
  expect(await input.evaluate((el: HTMLTextAreaElement) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  expect((await snapshot(page)).missing_information).toBeUndefined();
  await expect(gap.locator('input,textarea,select')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /添加待补充事项/ })).toHaveCount(0);
  await expect(gap.locator('.jf-options, .jf-linked, .jc-picker, select')).toHaveCount(0);
  await expect(gap).not.toContainText(/类别|关联事实|判断理由|信息状态|需补充的资料/);
  await expect(page.locator('.link-current')).toContainText('仅供查阅');
  await expect(second).toBeDisabled();
  await expect(gap.getByRole('button')).toHaveCount(0);
  await input.fill('1、');
  expect((await snapshot(page)).missing_information).toBeUndefined();
  await input.fill('合成材料，缺少完整报告，影响方案选择');
  await expect(gap.locator('#pending-hint')).toContainText('缺失项、资料不足的原因和受影响的决策');
  await input.press('Enter');
  await expect(input).toHaveValue('1、合成材料，缺少完整报告，影响方案选择\n2、');
  await input.press('Backspace');
  await expect(input).toHaveValue('1、合成材料，缺少完整报告，影响方案选择');
  await input.press('Enter');
  await page.keyboard.insertText('核实既往记录');
  await input.press('Enter');
  await expect(gap.locator('.done-badge')).toBeVisible();
  const saved = await snapshot(page);
  expect(saved.judgments.length).toBe(1);
  expect(saved.judgments[0].basis).toBeUndefined();
  expect(saved.judgments[0].fact_ids).toEqual(['F001']);
  expect(saved.missing_information).toEqual([
    { id: 'M001', item: '合成材料，缺少完整报告，影响方案选择', insufficiency: '', decision_impact: '' },
    { id: 'M002', item: '核实既往记录', insufficiency: '', decision_impact: '' },
  ]);
  await expect(nav.locator('option')).toHaveCount(4);
  expect(saved.facts.every((f: { action: string }) => f.action === 'pending')).toBe(true);
  await expect(page.getByRole('button', { name: '单条聚焦' })).toBeVisible();
  await page.locator('#judgment-J001').focus();
  await expect(page.locator('.link-current b')).toHaveText('J001');
  await second.click();
  await page.getByRole('button', { name: '折叠全部已完成' }).click();
  await expect(gap.locator('.fsub')).toHaveText('共 2 项');
  await expect(input).toBeHidden();
  await nav.selectOption('card-J003');
  await expect(gap).toBeHidden();
  const next = page.getByRole('button', { name: '下一条 →' });
  await next.click();
  await expect(nav).toHaveValue('card-pending');
  await expect(input).toHaveValue('1、合成材料，缺少完整报告，影响方案选择\n2、核实既往记录');
  await expect(page.locator('.judgment-card:visible')).toHaveCount(0);
  await expect(second).toBeDisabled();
  await expect(next).toBeDisabled();
  await page.getByRole('button', { name: '← 上一条' }).click();
  await expect(nav).toHaveValue('card-J003');
  await expect(page.locator('.link-current b')).toHaveText('J003');
  await steps.nth(2).click();
  await steps.nth(1).click();
  await expect(page.locator('.judgment-card')).toHaveCount(3);
  const edited = await snapshot(page);
  expect(edited.judgments[0].fact_ids).toEqual(['F001', 'F002']);
  expect(edited.missing_information).toEqual(saved.missing_information);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('方案清单拖入或选择阶段，取消不建卡，重复不多建，修改固定属性和本例补充分开', async ({ page, isMobile }) => {
  await page.goto(entry + '?case=case03');
  await page.locator('#stepsTop button').nth(2).click();
  const stage = page.locator('.pz-stage');
  const tpl = page.locator('.source-templates .plan-source').first();
  const plans = page.locator('.source-plans .plan-source');
  const existing = plans.first();
  async function place(source: Locator, target: number, cancel = false) {
    if (isMobile) {
      await source.locator('select').selectOption({ index: target + 1 });
      return;
    }
    const a = (await source.locator('button').boundingBox())!, b = (await stage.nth(target).boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
    await expect(page.locator('.plan-drag-preview')).toHaveCount(1);
    await expect(page.locator('.plan-drop-target')).toHaveCount(1);
    await expect(stage.nth(target)).toHaveAttribute('data-view', 'closed');
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.locator('.plan-drag-preview')).toHaveCount(0);
    await expect(page.locator('.plan-drop-target')).toHaveCount(0);
  }
  if (!isMobile) {
    await place(tpl, 0, true);
    await expect(plans).toHaveCount(0);
    expect((await snapshot(page)).plans).toEqual([]);
  }
  await place(tpl, 0);
  await expect(page.locator('#toast')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(plans).toHaveCount(1);
  const single = await snapshot(page);
  expect(single.plans.map((p: { id: string }) => p.id)).toEqual(['P001']);
  expect(single.paths[0].stages[0].plan_ids).toEqual(['P001']);
  await place(tpl, 0);
  // 列表记录方案数量，原位编辑卡只在点击具体引用后挂载。
  await expect(plans).toHaveCount(1);
  await expect(existing).toHaveAttribute('data-plan-source', 'P001');
  await expect(page.locator('.rx-card')).toHaveCount(0);
  const duplicate = await snapshot(page);
  expect(duplicate.plans).toEqual(single.plans);
  expect(duplicate.paths).toEqual(single.paths);
  await place(existing, 1);
  await expect(existing.locator('select option:disabled')).toHaveCount(3);
  const data = await snapshot(page);
  expect(data.plans).toHaveLength(1);
  expect(data.paths[0].stages.slice(0, 2).map((s: { plan_ids: string[] }) => s.plan_ids)).toEqual([['P001'], ['P001']]);
  const initial = data.plans[0];
  expect(initial.tier).toBeUndefined();
  expect(initial.safety_rules).toBeUndefined();
  expect(initial.basis).toBeUndefined();
  expect(initial.evidence).toBeUndefined();
  await stage.first().locator('button.pz-stage-toggle').click();
  await stage.first().locator('[data-use-id="P001"]').click();
  const card = stage.first().locator('#card-P001');
  await expect(card).toBeVisible();
  await expect(card.getByLabel('切换方案引用位置')).toHaveValue('0');
  await expect(card.locator('.case-conditions')).toHaveCount(0);
  await expect(card.locator('.fixed-summary')).not.toContainText('适用条件');
  await expect(card.locator('.fixed-summary')).toContainText(initial.safety_cases.plan.baseline);
  await expect(card.locator('.fixed-summary')).not.toContainText('证据与出处');
  await expect(card.locator('.patient-fields')).toHaveAttribute('open', '');
  await card.locator('.patient-fields > summary').click();
  await expect(card.locator('.patient-fields')).not.toHaveAttribute('open', '');
  await card.locator('.attribute-toggle').click();
  await card.getByRole('button', { name: '＋ 添加方案依据' }).click();
  await card.getByLabel('方案依据资料类型').selectOption('guideline');
  const basis = { type: 'guideline', name: '中华医学会乳腺外科临床实践指南（2026版）', location: '合成章节', level: '合成级别' };
  await card.locator('[data-reference-picker]').selectOption(basis.name);
  await expect(card.getByLabel('指南原级别（选填）')).toHaveValue('');
  await card.getByLabel('章节 / 条款').fill(basis.location);
  await card.getByLabel('指南原级别（选填）').fill(basis.level);
  await card.locator('.jb-actions').getByRole('button', { name: '收起' }).click();
  await expect(card.locator('.jb-preview')).toContainText('指南原级别 ' + basis.level);
  await card.getByLabel('基线核对').fill('合成基线');
  await expect(card.locator('.cond-builder, [aria-label="指标值"]')).toHaveCount(0);
  await expect(card.locator('.attribute-editor')).not.toContainText('适用条件');
  const scene = card.locator('.rx-scene-edit');
  const other = (await scene.locator('option').allTextContents()).find(s => s !== '未选场景' && s !== initial.scenario)!;
  await scene.selectOption(other);
  await card.getByLabel('证据等级', { exact: true }).fill('自定义等级');
  await card.locator('.attribute-end button').click();
  await expect(card.locator('.fixed-summary')).not.toContainText('适用条件');
  await expect(card.locator('.fixed-summary')).toContainText('合成基线');
  const source = card.locator('.fixed-summary a').filter({ hasText: basis.name });
  await expect(source).toContainText(basis.location);
  await expect(source).toContainText('指南原级别 ' + basis.level);
  await expect(card.locator('.fixed-summary strong')).toHaveText('证据等级 自定义等级');
  await expect(card.locator('.template-review')).toBeVisible();
  await card.locator('.patient-fields summary').first().click();
  const grade = card.getByLabel('推荐等级', { exact: true });
  await expect(grade).toHaveValue('');
  await expect(grade.locator('option')).toHaveText(['请选择', '1A', '1B', '2A', '2B', '3']);
  await grade.selectOption('2B');
  await expect(card.locator('.pz-stage-meta')).toContainText('推荐等级 2B');
  const edited = await snapshot(page);
  const updated = edited.plans[0];
  expect(updated.safety_cases.plan.baseline).toEqual('合成基线');
  expect(updated.conditions).toBeUndefined();
  expect(updated.evidence).toBe('自定义等级');
  expect(updated.tier).toBeUndefined();
  expect(updated.basis).toEqual(basis);
  const [first, second] = edited.paths[0].stages;
  expect(first.plan_uses).toMatchObject([{ plan_id: 'P001', tier: '2B' }]);
  expect(second.plan_uses?.[0]?.tier).toBeUndefined();
  await card.getByLabel('切换方案引用位置').selectOption('1');
  const secondCard = stage.nth(1).locator('#card-P001');
  await expect(secondCard.locator('.fixed-summary')).toContainText('合成基线');
  await expect(secondCard.getByLabel('推荐等级', { exact: true })).toHaveValue('');
  await secondCard.getByLabel('切换方案引用位置').selectOption('0');
  await expect(grade).toHaveValue('2B');
  await grade.selectOption('');
  const cleared = await snapshot(page);
  expect(cleared.plans[0].tier).toBeUndefined();
  expect(cleared.paths[0].stages[0].plan_uses?.[0]?.tier).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('阶段依据可直达第二页并关联多条临床结论，编辑与删除按编号同步', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.name));
  await page.goto(entry + '?case=case04');
  const third = page.locator('#stepsTop button').nth(2);
  await third.click();
  const stages = page.locator('.pz-stage');
  const first = stages.first(), second = stages.nth(1);
  const picker = (row: Locator) => row.getByLabel('关联临床结论', { exact: true });
  const linked = (row: Locator, id: string) => row.locator('[data-stage-judgment="' + id + '"]');
  await first.locator('.pz-stage-toggle').click();
  await expect(picker(first)).toHaveCount(0);
  await first.getByRole('button', { name: /去第 2 步填写临床结论/ }).click();
  await page.locator('#judgment-J001').fill('合成结论一');
  await page.getByText('+ 添加临床结论', { exact: true }).click();
  await page.locator('#judgment-J004').fill('自定义结论一');
  await page.getByText('+ 添加临床结论', { exact: true }).click();
  await page.locator('#judgment-J005').fill('合成结论二 <示例> ' + '较长结论'.repeat(30));
  await third.click();
  await expect(first).toHaveAttribute('data-view', 'pinned');
  await picker(first).selectOption('J001');
  await expect(picker(first).locator('option[value="J001"]')).toHaveCount(0);
  await picker(first).selectOption('J005');
  await expect(linked(first, 'J005')).toContainText('<示例>');
  await expect(linked(first, 'J005').locator('示例')).toHaveCount(0);
  await expect(first.locator('.pz-stage-note')).toContainText('J001、J005');
  await second.locator('.pz-stage-toggle').click();
  await picker(second).selectOption('J005');
  const result = await snapshot(page);
  expect(result.paths[0].stages.map((s: { judgment_ids: string[] }) => s.judgment_ids))
    .toEqual([['J001', 'J005'], ['J005'], []]);
  expect(result.plans).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await linked(first, 'J005').locator('[data-stage-judgment-open]').click();
  await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(1);
  await expect(page.locator('#judgment-J005')).toBeVisible();
  await page.locator('#judgment-J005').fill('修订后的临床结论');
  await page.getByRole('button', { name: '上移 J005' }).click();
  await third.click();
  for (const stage of [first, second]) await expect(linked(stage, 'J005')).toContainText('修订后的临床结论');
  await first.getByRole('button', { name: '解除临床结论 J005' }).click();
  await expect(linked(first, 'J005')).toHaveCount(0);
  await expect(picker(first).locator('option[value="J005"]')).toHaveCount(1);
  await linked(second, 'J005').locator('[data-stage-judgment-open]').click();
  await page.getByRole('button', { name: '删除临床结论 J005' }).click();
  await third.click();
  const after = await snapshot(page);
  expect(after.paths[0].stages.map((s: { judgment_ids: string[] }) => s.judgment_ids)).toEqual([['J001'], [], []]);
  expect(after.paths[0].stages[1].ref).toBeUndefined();
  expect(after.paths[0].stage_relations).toEqual(result.paths[0].stage_relations);
  expect(errors).toEqual([]);
});

test('治疗阶段的叉需确认，取消保留引用，确认仅删除目标阶段及其连接', async ({ page }) => {
  await page.goto(entry + '?case=case04');
  await page.locator('#stepsTop button').nth(2).click();
  const remove = page.getByRole('button', { name: '删除阶段 初始治疗决策', exact: true });
  await page.locator('.source-templates select').first().selectOption({ index: 2 });
  const before = await snapshot(page);
  const path = before.paths[0];
  expect(path.stages[1].plan_ids).toEqual(['P001']);
  const prompts: string[] = [];
  page.on('dialog', async dialog => {
    prompts.push(dialog.type() + ' ' + dialog.message());
    if (prompts.length === 1) await dialog.dismiss();
    else await dialog.accept();
  });
  await remove.click();
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toMatch(/^confirm .*初始治疗决策/);
  await expect(remove).toBeVisible();
  expect(JSON.stringify(await snapshot(page)) === JSON.stringify(before)).toBe(true);
  await remove.click();
  expect(prompts).toHaveLength(2);
  await expect(remove).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.plans).toEqual(before.plans);
  expect(after.paths[0].stages.map((s: { id: string }) => s.id)).toEqual([path.stages[0].id, path.stages[2].id]);
  expect(after.paths[0].stage_relations).toMatchObject([{from:path.stages[0].id, to:path.stages[2].id}]);
  await page.locator('.stage-remove').first().click();
  await expect(page.locator('.stage-remove')).toHaveCount(1);
  await expect(page.locator('.stage-remove')).toBeEnabled();
  expect(prompts).toHaveLength(3);
});

test('旧版文本预填明确报错，没有预填时全部为待确认', async ({ page }) => {
  const html = readFileSync(resolve(import.meta.dirname, '../标注工作台.html'), 'utf8');
  const current = { id: 'case99', source: 'case99', count: 1, example: false };
  const sample = { id: current.id, cancer: '乳腺癌', reports: [{ id: 'SRC-01', title: '合成', html: '<p>合成材料</p>' }] };
  let old = true;
  await page.route(entry, route => {
    const clinicalDraft = old ? { cancer: sample.cancer, stage: { value: '自由文本', factIds: [] } } : undefined;
    const payload = JSON.stringify({ catalog: [current], cases: { case99: { ...sample, clinicalDraft } } }).replaceAll('<', '\\u003c');
    return route.fulfill({ contentType: 'text/html;charset=utf-8', body: html.replace('<!-- offline-data -->',
      '<script type="application/json" id="offline-data">' + payload + '</script>') });
  });
  await page.goto(entry);
  await expect(page.getByRole('alert')).toContainText('分期分型预填与当前病例或选项不匹配');
  await expect(page.locator('#workspace')).toHaveCount(0);
  old = false;
  await page.reload();
  await page.locator('#stepsTop button').nth(1).click();
  await expect(page.locator('.clinical-fixed option:checked[value="待确认"]')).toHaveCount(7);
  await expect(page.locator('#judgment-J001')).toHaveValue('');
});

test('非法病例编号不得加载其他病例', async ({ page }) => {
  await page.goto(entry + '?case=case9999');
  await expect(page.getByRole('alert')).toContainText('没有找到指定病例');
  await expect(page.locator('#workspace')).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(0);
});
