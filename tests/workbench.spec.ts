import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const entry = pathToFileURL(resolve(import.meta.dirname, '../标注工作台.html')).href + '?case=02-30';
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
// 以固定三项和治疗阶段引用为准。仅保存摘要，不在测试目录保留病历与导出结果。
const baseline = '7480608ab82e65eeca7ac0c76325ee6cea210e23a278b27f4764641735e96dd7';

interface Snapshot {
  case_id: string;
  facts: { id: string; action: string; text: string; report_usage: string; report_id: string; report_section: number; verbatim: string }[];
  judgments: { id: string; category: string; text: string; fact_ids: string[]; basis?: { name: string } }[];
  missing_information: { id: string; item: string; basis?: { name: string } }[];
  plans: { id: string; text: string; judgment_ids: string[]; plan_type: string; safety_cases?: Record<string, { baseline: string }>; safety_notes?: unknown[] }[];
  paths: { id: string; stages: { id: string; order: number; ref?: string; judgment_ids: string[]; plan_ids: string[]; decisions: { branches: { condition: string; plan_ids: string[] }[] }[] }[]; stage_relations: unknown[]; relations: unknown[] }[];
  treatment_stages: { id: string; name: string; order: number; tasks: { path_id: string; stage_id: string }[] }[];
  negative_rubrics: unknown[];
}

const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    const remote: string[] = [];
    page.on('pageerror', error => errors.push(error.name));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.type()); });
    page.on('request', request => {
      if (/^https?:/.test(request.url())) remote.push(new URL(request.url()).hostname);
    });
    await page.goto(entry);
    await expect(page.locator('#workspace')).toHaveAttribute('data-step', '1');
    await use(page);
    expect(errors).toEqual([]);
    expect(remote).toEqual([]);
  },
});

async function go(page: Page, step: number) {
  await page.locator('#stepsTop button').nth(step - 1).click();
  await expect(page.locator('#workspace')).toHaveAttribute('data-step', String(step));
}

async function download(page: Page): Promise<Snapshot> {
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON' }).click();
  const result = await file;
  expect(result.suggestedFilename()).toBe('02-30.json');
  const parts: Buffer[] = [];
  for await (const part of await result.createReadStream()) parts.push(part);
  const data = JSON.parse(Buffer.concat(parts).toString('utf8')) as Snapshot;
  await result.delete();
  return data;
}

async function expectWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

test('离线导航、原文搜索、全部标注字段与三步布局', async ({ page }) => {
  await expect(page.locator('#stepsTop button')).toHaveCount(3);
  await expect(page.locator('#caseCancer option')).toHaveCount(5);
  await expect(page.locator('#caseCancer')).toHaveValue('乳腺癌');
  await expect(page.locator('.fact-table tbody tr')).toHaveCount(5);
  await expect(page.locator('#evidenceBody article')).toHaveCount(14);
  await expectWidth(page);
  const original = await download(page);
  expect(original.plans.every(p => !('conditions' in p) && !('condGroups' in p))).toBe(true);
  expect(digest(original)).toBe(baseline);
  // 原独立分期作为自定义结论保存；空白前序治疗不占用导出条目。
  expect(original.judgments.map(j => j.id)).toEqual(['J001', 'J003', 'J004', 'J005', 'J006', 'J007']);
  expect(original.judgments.map(j => j.category)).toEqual([
    '目前诊断', '下一治疗阶段', '耐受性评估', '治疗决策', '治疗决策', '诊断、分期、分型',
  ]);
  const path = original.paths[0];
  expect(path.stages.map(s => s.judgment_ids)).toEqual([['J004'], ['J005'], ['J006'], ['J006']]);
  expect(path.stages.some(s => Object.hasOwn(s, 'ref'))).toBe(false);
  expect(original.plans.map(p => p.judgment_ids)).toEqual([['J003', 'J004'], ['J003', 'J004'], ['J005'], ['J006'], ['J006']]);
  expect(path.stages.map(s => s.order)).toEqual([1, 1, 1, 1]);
  expect(original.treatment_stages.map(s => s.order)).toEqual([1, 1, 1, 1]);
  expect(original.treatment_stages.map(s => s.tasks)).toEqual(path.stages.map(s => [{ path_id: path.id, stage_id: s.id }]));
  expect(original.negative_rubrics).toHaveLength(2);
  expect(original.facts.filter(f => f.report_usage === 'analysis_only')).toHaveLength(6);
  await page.getByRole('button', { name: '原文', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.report-list button')).toHaveCount(14);
  const search = dialog.getByRole('searchbox');
  await search.fill('乳');
  const count = dialog.locator('output');
  await expect(count).toHaveText(/^1 \/ \d+$/);
  await search.press('Enter');
  await expect(count).toHaveText(/^2 \/ \d+$/);
  await search.press('Shift+Enter');
  await expect(count).toHaveText(/^1 \/ \d+$/);
  await search.fill('[*]未匹配的测试文本');
  await expect(count).toHaveText('无匹配');
  await search.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '关闭原始报告' }).click();
  await go(page, 2);
  await expect(page.locator('.judgment-card')).toHaveCount(7);
  await expect(page.locator('.missing-info-card')).toHaveCount(1);
  await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(1);
  await expect(page.locator('#judgment-J001')).toBeVisible();
  await page.getByRole('button', { name: '查看全部', exact: true }).click();
  await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(8);
  await expect(page.locator('#leftStack #factList')).toBeVisible();
  for (const [id, role] of [['J001', '目前诊断'], ['J002', '前序治疗'], ['J003', '下一治疗阶段']]) {
    const card = page.locator('#card-' + id);
    await expect(card.locator('summary.hd .ttl')).toHaveText(role);
    await expect(card.locator('summary.hd button, select[aria-label="判断类别"]')).toHaveCount(0);
  }
  for (const { id, category } of original.judgments.slice(2)) {
    await expect(page.locator('#gap-category-' + id)).toHaveValue(category);
  }
  await expectWidth(page);
  await go(page, 3);
  await expect(page.locator('.pz-stage')).toHaveCount(4);
  await expect(page.locator('.rx-card')).toHaveCount(0);
  await expect(page.locator('#leftStack .source-plans .source-open')).toHaveCount(5);
  await page.locator('[data-template-group="全部"]').click();
  await expect(page.locator('.tpl-item')).toHaveCount(27);
  await expect(page.locator('#uiBottom button')).toHaveCount(1);
  await expectWidth(page);
  expect(digest(await download(page))).toBe(baseline);
  await page.reload();
  await expect(page.locator('#workspace')).toHaveAttribute('data-step', '1');
  expect(digest(await download(page))).toBe(baseline);
});

test('仅表格底部翻页，上方可直接定位事实，原文区仍能按报告跳转', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
  const bottom = page.getByRole('navigation', { name: '事实分页' });
  const picker = page.getByRole('combobox', { name: '定位事实' });
  const report = page.getByRole('combobox', { name: '跳转报告' });
  await expect(page.locator('.fact-pages')).toHaveCount(1);
  await expect(page.locator('.fact-table-scroll + .fact-pages')).toHaveCount(1);
  await expect(page.locator('#workspace').getByRole('button', { name: /上一页|下一页/ })).toHaveCount(2);
  await expect(bottom.getByRole('button', { name: /上一页/ })).toBeDisabled();
  await expect(bottom.locator('.page-count')).toHaveText('第 1 / 3 页 · 共 14 条');
  const buttonTops = await bottom.getByRole('button').evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().top));
  expect(buttonTops[0]).toBe(buttonTops[1]);
  await picker.selectOption('card-F011');
  await expect(bottom.locator('.page-count')).toHaveText('第 3 / 3 页 · 共 14 条');
  await expect(bottom.getByRole('button', { name: '确认本页' })).toBeVisible();
  await report.selectOption('SRC-02');
  await expect(page.locator('#evidenceBody article').nth(1).locator('iframe[height]')).toBeInViewport();
  await expect(picker).toHaveValue('card-F011');
  await bottom.getByRole('button', { name: /上一页/ }).click();
  await expect(picker).toBeFocused();
  await expect(page.locator('#card-F006 .fact-statement')).toBeInViewport();
  await expect(bottom.locator('.page-count')).toHaveText('第 2 / 3 页 · 共 14 条');
  expect(digest(await download(page))).toBe(baseline);
  await bottom.getByRole('button', { name: '确认并下一页' }).click();
  await expect(picker).toBeFocused();
  await expect(page.locator('#card-F011 .fact-statement')).toBeInViewport();
  await expect(bottom.locator('.page-count')).toHaveText('第 3 / 3 页 · 共 14 条');
  await expectWidth(page);
});

test('规范陈述优先显示，长摘录可原位展开且点击来源不会错行', async ({ page, isMobile }) => {
  const picker = page.getByRole('combobox', { name: '定位事实' });
  await picker.selectOption('card-F011');
  const row = page.locator('#card-F012');
  const statement = row.locator('.fact-statement');
  const quote = row.locator('.fact-quote');
  const source = row.locator('.source-link');
  const size = (field: Locator) => field.evaluate(el => ({
    width: el.clientWidth, height: el.clientHeight, text: el.scrollHeight, font: parseFloat(getComputedStyle(el).fontSize),
  }));
  const main = await size(statement);
  const preview = await size(quote);
  expect(main.width).toBeGreaterThan(preview.width);
  expect(main.font).toBeGreaterThan(preview.font);
  expect(main.height + 1).toBeGreaterThanOrEqual(main.text);
  expect(preview.height).toBeLessThan(preview.text);
  const activate = (field: Locator) => isMobile ? field.tap() : field.click();
  await activate(quote);
  await expect(quote).toBeFocused();
  const expanded = await size(quote);
  expect(expanded.height + 1).toBeGreaterThanOrEqual(expanded.text);
  await activate(source);
  await expect(page.locator('#evidenceNote')).toContainText('F012');
  await expect.poll(async () => (await size(quote)).height).toBe(preview.height);
  await statement.focus();
  await statement.press('Tab');
  await expect(quote).toBeFocused();
  expect((await size(quote)).height).toBe(expanded.height);
  await quote.press('Tab');
  await expect(source).toBeFocused();
  expect((await size(quote)).height).toBe(preview.height);
  expect(digest(await download(page))).toBe(baseline);
});

test('原文与校验区按可用宽度分配，长摘录和操作区保持可读', async ({ page, isMobile }) => {
  const reader = page.locator('#leftStack');
  const review = page.locator('#workspace');
  if (isMobile) {
    expect(await reader.evaluate(el => el.clientWidth)).toBe(await review.evaluate(el => el.clientWidth));
    await expectWidth(page);
    return;
  }
  for (const width of [1600, 1366, 1280, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    const metrics = await page.evaluate(() => {
      const size = (selector: string) => document.querySelector(selector)!.clientWidth;
      const table = document.querySelector('.fact-table-scroll')!;
      return {
        reader: size('#leftStack'), review: size('#workspace'),
        controls: size('tbody .fact-controls-cell'),
        overflow: table.scrollWidth - table.clientWidth,
        clipped: [...table.querySelectorAll('textarea, .source-link')].some(el =>
          el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1),
      };
    });
    if (width >= 1280) {
      expect(metrics.reader).toBeGreaterThanOrEqual(width * 0.36);
      expect(metrics.review).toBeGreaterThanOrEqual(720);
      expect(metrics.review).toBeLessThanOrEqual(830);
    }
    expect(metrics.controls).toBeLessThanOrEqual(120);
    expect(metrics.overflow).toBe(0);
    expect(metrics.clipped).toBe(false);
    await expectWidth(page);
  }
});

test('滚到底时可直接编辑末行，步骤按钮和桌面病历栏都在视口内', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator('#evidenceBody iframe[height]').first().waitFor();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const bottom = page.locator('#uiBottom');
  const last = page.locator('.fact-table tbody .fact-statement').last();
  await expect(bottom).toBeInViewport({ ratio: 1 });
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#confirmFactPage')).toBeInViewport({ ratio: 1 });
  if (!isMobile) {
    await expect(page.locator('#evidenceTitle')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.fact-pool-toggle')).toBeInViewport({ ratio: 1 });
  }
  expect(await bottom.evaluate(el => innerHeight - el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(20);
  await last.click();
  await expect(last).toBeFocused();
  await expect(bottom).toBeInViewport({ ratio: 1 });
});

test('事实池向下收起，保留阅读位置、搜索和勾选，其他步骤仍能直接打开事实池', async ({ page }) => {
  const reader = page.locator('#evidenceBody');
  const list = page.locator('#factList');
  const toggle = page.locator('.fact-pool-toggle');
  const search = page.locator('#factSearch');
  const height = () => reader.evaluate(el => el.clientHeight);
  const stack = page.locator('#leftStack');
  const waitForPanel = () => stack.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
  });
  await expect(reader.locator('iframe[height]').first()).toBeVisible();
  await expect(toggle).toHaveAccessibleName('展开抽取事实池');
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await expect(list).toBeHidden();
  const full = await height();
  await reader.evaluate(el => { el.scrollTop = 120; });
  await toggle.click();
  await expect(toggle).toHaveAccessibleName('收起抽取事实池');
  await waitForPanel();
  await expect.poll(height).toBeLessThan(full - 100);
  await search.fill('F002');
  await expect(list.locator('.fact')).toHaveCount(1);
  const check = page.getByRole('button', { name: '用于关联 F002' });
  await check.click();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('已勾选 1 / 14');
  await expect(search).toBeHidden();
  await waitForPanel();
  // 侧栏吸顶时可用高度增加，按当前栏高检查原文是否填满剩余空间。
  expect(await stack.evaluate(el => el.clientHeight - el.querySelector('#evidencePanel')!.clientHeight)).toBeLessThan(62);
  expect(await height()).toBeGreaterThanOrEqual(full);
  expect(await reader.evaluate(el => el.scrollTop)).toBe(120);
  await toggle.press('Enter');
  await expect(search).toHaveValue('F002');
  await expect(check).toHaveAttribute('aria-pressed', 'true');
  await toggle.press('Space');
  await page.locator('#evidenceToggle').click();
  await expect(reader).toBeHidden();
  await expect(list).toBeVisible();
  await toggle.click();
  await expect(reader).toBeVisible();
  await expect(list).toBeHidden();
  await go(page, 2);
  await expect(list).toBeVisible();
  await page.locator('#leftToggle').click();
  await expect(list).toBeHidden();
  await page.locator('#leftToggle').click();
  await expect(list).toBeVisible();
  await expect(toggle).toHaveCount(0);
  await page.locator('#close-fact-drawer').click();
  await go(page, 1);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  if (page.viewportSize()!.width < 851) {
    await page.setViewportSize({ width: 320, height: 568 });
    await toggle.click();
    await waitForPanel();
    const expandedHeight = await height();
    const total = await stack.evaluate(el => el.clientHeight);
    await toggle.click();
    await waitForPanel();
    expect(await stack.evaluate(el => el.clientHeight)).toBe(total);
    expect(await height()).toBeGreaterThan(expandedHeight + 150);
  }
  await expectWidth(page);
  expect(digest(await download(page))).toBe(baseline);
});

test('原位草稿、撤销删除、整页确认、连续阅读补录与刷新提醒', async ({ page }) => {
  const table = page.locator('.fact-table');
  await expect(table.locator('thead .fact-controls-cell')).toHaveText('事实状态 / 校验');
  await expect(table.locator('[data-fact-field="report_usage"]')).toHaveCount(0);
  await expect(page.locator('#workspace')).not.toContainText(/报告要求|需明确指出|仅用作分析/);
  const usage = (await download(page)).facts.map(f => f.report_usage);
  const first = page.locator('#card-F001');
  await first.getByRole('combobox', { name: 'F001 事实状态' }).selectOption('pending_result');
  const actionsFit = (row: Locator) => row.locator('.fact-review-line').evaluate(el => el.scrollWidth <= el.clientWidth);
  expect(await actionsFit(first)).toBe(true);
  const text = first.locator('[data-fact-field="text"]');
  await text.fill('合成的事实修订');
  await go(page, 2);
  await go(page, 1);
  await expect(text).toHaveValue('合成的事实修订');
  await first.locator('.fact-type').selectOption('症状');
  const second = page.locator('#card-F002');
  await second.getByRole('button', { name: '删除', exact: true }).click();
  expect(await actionsFit(second)).toBe(true);
  await second.getByRole('button', { name: '撤销删除' }).click();
  await page.locator('#confirmFactPage').click();
  await expect(page.locator('#card-F006')).toBeVisible();
  const corrected = await download(page);
  expect(corrected.facts.map(f => f.report_usage)).toEqual(usage);
  expect(corrected.facts[0]).toMatchObject({ status: 'pending_result' });
  expect(corrected.facts.slice(0, 5).map(f => f.action)).toEqual(['corrected', 'confirmed', 'confirmed', 'confirmed', 'confirmed']);
  expect(corrected.facts[0].text).toBe('合成的事实修订');
  await page.locator('.fact-add').click();
  const newRow = page.locator('#card-F015');
  await expect(newRow.locator('.fact-controls-cell select')).toHaveCount(1);
  await expect(newRow.locator('[data-fact-field="text"]')).toBeFocused();
  await page.locator('#confirmFactPage').click();
  await expect(newRow).toHaveClass(/has-draft/);
  await newRow.locator('[data-fact-field="text"]').fill('合成补录');
  await page.locator('#addReportSelect').selectOption('SRC-01');
  await expect(newRow.locator('.source-link')).toHaveText(/^SRC-01 · (?!SRC-01 · )/);
  await page.locator('#evidenceBody article').first().frameLocator('iframe').locator('body').evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && (node.textContent || '').trim().length < 8) node = walker.nextNode();
    if (!node) throw new Error('No selectable HTML text');
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, 8);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.locator('#quoteReportSelection').click();
  await newRow.getByRole('button', { name: '保存' }).click();
  await expect(newRow.locator('.source-link')).toHaveText(/^SRC-01 · (?!SRC-01 · )/);
  const added = (await download(page)).facts.at(-1)!;
  expect(added.report_usage).toBeNull();
  expect(added.report_id).toBe('SRC-01');
  expect(added.report_section).toBe(0);
  expect(added.verbatim.length).toBeGreaterThan(0);
  await newRow.locator('[data-fact-field="text"]').fill('未导出测试修改');
  const dialogs: string[] = [];
  page.on('dialog', async dialog => { dialogs.push(dialog.type()); await dialog.accept(); });
  await page.reload();
  expect(dialogs).toEqual(['beforeunload']);
  expect(digest(await download(page))).toBe(baseline);
});

async function editSource(card: Locator) {
  await expect(card.getByLabel('判断依据资料类型')).toHaveValue('guideline');
  const picker = card.locator('[data-reference-picker]');
  const value = await picker.locator('option').nth(1).getAttribute('value');
  await picker.selectOption(value!);
  const chapter = card.locator('.jb-fields .inp').first();
  await chapter.fill('测试章节');
  await picker.selectOption('');
  const manual = card.locator('[data-reference-name]');
  await manual.fill('手动测试来源');
  await picker.selectOption(value!);
  await expect(chapter).toHaveValue('测试章节');
  await picker.selectOption('');
  await expect(manual).toHaveValue('手动测试来源');
}

test('示例前序治疗固定且可补写，独立分期及治疗任务引用保持不变', async ({ page }) => {
  await go(page, 2);
  await page.getByLabel('选择标注条目').selectOption('card-J002');
  await page.getByRole('button', { name: '展开全部', exact: true }).click();
  await expect(page.locator('#judgment-stage-J002, #gap-category-J002')).toHaveCount(0);
  const prior = page.locator('#judgment-J002');
  await expect(prior).toHaveValue('');
  const before = await download(page);
  expect(digest(before)).toBe(baseline);
  await prior.fill('合成前序治疗');
  const after = await download(page);
  expect(after.judgments[1]).toMatchObject({ id: 'J002', category: '前序治疗', text: '合成前序治疗' });
  after.judgments.splice(1, 1);
  expect(digest(after)).toBe(baseline);
  await page.getByLabel('选择标注条目').selectOption('card-J007');
  await expect(page.locator('#gap-category-J007')).toHaveValue('诊断、分期、分型');
  await expect(page.locator('#judgment-stage-J007 select')).toHaveCount(5);
  const originalStage = await page.locator('#judgment-J007').inputValue();
  expect(originalStage === before.judgments.at(-1)!.text).toBe(true);
});

test('示例四条 M 事项和说明汇集在同一框，追加时原记录和判断依据不变，路径可逐条引用', async ({ page }) => {
  await go(page, 2);
  await page.getByText('+ 添加临床结论', { exact: true }).click();
  const judgment = page.locator('.judgment-card').last();
  await judgment.locator('input.inp').first().fill('合成判断');
  await judgment.locator('.jf-options summary').click();
  await judgment.locator('.jf-menu input').first().check();
  await judgment.getByText('添加所选', { exact: true }).click();
  await judgment.locator('.jc-choice').nth(1).click();
  await judgment.locator('.jc-gap textarea').first().fill('测试原因');
  await judgment.locator('.jc-gap textarea').last().fill('测试判定条件');
  await editSource(judgment);
  const original = (await download(page)).missing_information;
  await page.getByRole('button', { name: '填写待补充事项' }).click();
  const gap = page.locator('.missing-info-card');
  await expect(gap).toHaveCount(1);
  const input = gap.getByRole('textbox');
  await expect(input).toBeFocused();
  const content = await input.inputValue();
  expect(content.split('\n').filter(line => /^\d+、/.test(line))).toEqual(original.map((g, i) => (i + 1) + '、' + g.item));
  expect(content.match(/资料不足：/g)).toHaveLength(4);
  await input.press('Control+End');
  await input.press('Enter');
  await page.keyboard.insertText('测试资料缺口');
  await expect(input).toHaveValue(content + '\n5、测试资料缺口');
  await go(page, 3);
  const first = page.locator('.pz-stage').first();
  await first.locator('.pz-stage-toggle').click();
  await first.locator('[onclick^="openStageBranchPicker"]').click();
  const choices = first.getByLabel('选择第 2 步待补充事项');
  await expect(choices.locator('option').last()).toHaveText(/测试资料缺口/);
  const result = await download(page);
  expect(result.judgments.at(-1)?.basis?.name).toBe('手动测试来源');
  expect(result.judgments.at(-1)?.fact_ids).toEqual(['F001']);
  expect(result.missing_information.at(-1)).toMatchObject({ id: 'M005', item: '测试资料缺口' });
  expect(result.missing_information.slice(0, 4)).toEqual(original);
  await expectWidth(page);
});

test('方案列表同一方案只显示一次，可分别回到每条条件分支，来回查看不改变导出', async ({ page }) => {
  await go(page, 3);
  const list = page.getByRole('region', { name: '方案列表', exact: true });
  const row = list.locator('[data-listed-plan="P001"]');
  const select = page.locator('[data-plan-source="P001"] select');
  await select.selectOption('PT000/T2/gap:M001:B2');
  await select.selectOption('PT000/T3/gap:M002:B1');
  const expected = digest(await download(page));
  await expect(list.locator('[data-listed-plan]')).toHaveCount(5);
  await expect(row).toHaveCount(1);
  const places = row.locator('.plan-list-places button');
  await expect(places.filter({ hasText: 'M001' })).toHaveCount(2);
  await expect(places.filter({ hasText: 'M002' })).toHaveCount(1);
  for (const [mid, index, outcome] of [['M001', 1, 'B2'], ['M002', 0, 'B1']] as const) {
    await places.filter({ hasText: mid }).nth(index).click();
    await expect(page.locator('[data-inline-plan="gap:' + mid + ':' + outcome + '"] #card-P001')).toBeVisible();
    await expect(page.locator('.rx-card')).toHaveCount(1);
    const selected = await page.getByLabel('切换方案引用位置').inputValue();
    await row.locator('.plan-list-toggle').click();
    await expect(row.locator('#card-P001')).toBeVisible();
    await expect(row.getByLabel('切换方案引用位置')).toHaveValue(selected);
    const branch = row.locator('.case-conditions');
    await expect(branch.locator('dt')).toHaveText('所属分支');
    await expect(branch.locator('dd')).toContainText(mid);
    await expect(branch.locator('dd')).not.toContainText(mid === 'M001' ? 'M002' : 'M001');
    await expect(page.locator('.rx-card')).toHaveCount(1);
    await row.locator('[data-close-plan]').click();
    await expect(row.locator('.plan-list-toggle')).toBeFocused();
    expect(digest(await download(page))).toBe(expected);
  }
  await expectWidth(page);
});

test('方案清单可选到同阶段的另一条分支，单条件可定位，草稿模板保存后只建一张卡', async ({ page }) => {
  await go(page, 3);
  const first = page.locator('.pz-stage').first();
  const select = page.locator('[data-plan-source="P001"] select');
  await expect(select.locator('option[value="PT000/T2/gap:M001:B1"]')).toBeDisabled();
  await expect(select.locator('option[value="PT000/T2/gap:M001:B2"]')).toBeEnabled();
  await select.selectOption('PT000/T2/gap:M001:B2');
  await expect(select.locator('option[value="PT000/T2/gap:M001:B2"]')).toBeDisabled();
  await select.selectOption('PT000/T3/gap:M002:B1');
  const before = await download(page);
  const [a, b] = before.paths[0].stages;
  expect(a.plan_ids).toEqual(['P001', 'P002']);
  expect(a.decisions[0].branches.map(t => t.plan_ids)).toEqual([['P001'], ['P002', 'P001']]);
  expect(b.plan_ids).toEqual(['P003']);
  expect(b.decisions[0].branches[0].plan_ids).toEqual(['P003', 'P001']);
  const start = first.locator('.gap-hd-actions button[onclick^="openGapBranch"]').first();
  const panel = first.locator('[data-gap-editor]');
  const template = page.locator('.source-templates select').first();
  for (const save of [false, true]) {
    await start.click();
    await expect(panel.locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(panel.getByLabel('判断方式')).toHaveCount(0);
    await expect(panel.getByLabel('评估结果')).toHaveCount(1);
    await template.selectOption('PT000/T2/gap:M001:B3');
    await template.selectOption('PT000/T2/gap:M001:B3');
    await expect(panel.locator('.pending-template')).toHaveCount(1);
    await panel.getByText('保存分支', { exact: true }).click();
    await expect(panel.locator('[data-branch-error]')).toHaveText(/填写完整/);
    expect(digest(await download(page))).toBe(digest(before));
    if (!save) {
      await panel.getByText('取消', { exact: true }).click();
      expect(digest(await download(page))).toBe(digest(before));
    }
  }
  await panel.locator('[data-gap-cond-value]').fill('测试结果');
  await panel.getByText('保存分支', { exact: true }).click();
  const after = await download(page);
  expect(after.plans.length).toBe(before.plans.length + 1);
  expect(after.paths[0].stages[0].decisions[0].branches[2].plan_ids).toEqual([after.plans.at(-1)?.id]);
  expect(after.paths[0].stages[0].plan_ids).toEqual(a.plan_ids);
  await expectWidth(page);
});

test('收起时可选分支，展开后可通过拖动或阶段内选择精确加到条件行', async ({ page, isMobile }) => {
  await go(page, 3);
  const first = page.locator('.pz-stage').first();
  async function drag(button: Locator, target: Locator) {
    await target.scrollIntoViewIfNeeded();
    const a = (await button.boundingBox())!, b = (await target.boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
    await expect(target).toHaveClass(/plan-drop-target/);
    await expect(page.locator('.plan-drop-target')).toHaveCount(1);
    await page.mouse.up();
  }
  const tpl = page.locator('.source-templates .source-open').first();
  if (isMobile) {
    await page.locator('.source-templates select').first().selectOption('PT000/T2/gap:M001:B2');
  } else {
    await drag(tpl, first);
    const choices = first.getByRole('group', { name: '选择方案落点' });
    await expect(choices).toBeVisible();
    await expect(first).toHaveAttribute('data-view', 'closed');
    await page.keyboard.press('Escape');
    await expect(choices).toHaveCount(0);
    expect(digest(await download(page))).toBe(baseline);
    await drag(tpl, first);
    await choices.getByRole('button').nth(2).click();
  }
  await expect(first).toHaveAttribute('data-view', 'pinned');
  const row = first.locator('[data-outcome="B1"]');
  if (isMobile) await first.locator('[data-stage-ref-picker]').selectOption('gap:M001:B1/P003');
  else await drag(page.locator('[data-plan-source="P003"] button'), row);
  const data = await download(page);
  const top = data.paths[0].stages[0];
  expect(data.plans.length).toBe(6);
  expect(top.plan_ids).toEqual(['P001', 'P002']);
  expect(top.decisions[0].branches.map(b => b.plan_ids)).toEqual([['P001', 'P003'], ['P002', data.plans.at(-1)!.id]]);
  await expectWidth(page);
});

test('分支编辑暂存，取消后不改变导出，保存后只写入一次', async ({ page }) => {
  await go(page, 3);
  const first = page.locator('.pz-stage').first();
  const panel = first.locator('[data-gap-editor]');
  const start = first.locator('.gap-hd-actions button[onclick^="openGapBranch"]').first();
  await first.locator('.pz-stage-toggle').click();
  await start.click();
  await panel.getByText('保存分支', { exact: true }).click();
  await expect(panel.locator('[data-branch-error]')).toHaveText(/填写完整/);
  await panel.locator('[data-gap-cond-value]').first().fill('测试条件');
  await panel.getByLabel('引用已有方案').selectOption('P003');
  expect(digest(await download(page))).toBe(baseline);
  await panel.getByText('取消', { exact: true }).click();
  expect(digest(await download(page))).toBe(baseline);
  await start.click();
  await panel.locator('[data-gap-cond-value]').first().fill('已核对的测试条件');
  await panel.getByLabel('引用已有方案').selectOption('P003');
  await go(page, 2);
  await go(page, 3);
  await expect(panel.locator('[data-gap-cond-value]').first()).toHaveValue('已核对的测试条件');
  await panel.getByText('保存分支', { exact: true }).click();
  const saved = await download(page);
  const branches = saved.paths[0].stages[0].decisions[0].branches;
  expect(branches).toHaveLength(3);
  expect(branches.at(-1)?.plan_ids).toEqual(['P003']);
  expect(branches.at(-1)?.condition).toBe('已核对的测试条件');
  await expectWidth(page);
});

test('分支只填写评估结果和方案，方案卡只读展示所属分支，切换引用不串用', async ({ page }) => {
  await go(page, 3);
  const first = page.locator('.pz-stage').first();
  const before = await download(page);
  const card = page.locator('#card-P003');
  const conditions = card.locator('.case-conditions');
  const anotherStage = page.locator('.pz-stage').nth(1);
  await expect(anotherStage.locator('[data-outcome="B1"] [data-stage-plan-name="P003"]')).toHaveCount(1);
  await first.locator('.pz-stage-toggle').click();
  await first.locator('.gap-hd-actions button[onclick^="openGapBranch"]').first().click();
  const panel = first.locator('[data-gap-editor]');
  await expect(panel).toContainText('M001');
  await expect(panel.locator('.net-cond-group,[data-gap-cond-preview],.branch-condition-tools')).toHaveCount(0);
  await expect(panel.getByRole('textbox')).toHaveCount(1);
  await expect(panel.getByRole('combobox')).toHaveCount(1);
  // 同一行内的引用和新建按钮应并排，避免下拉框占满可用宽度。
  const choose = panel.getByLabel('引用已有方案');
  const create = panel.getByRole('button', { name: '新建方案' });
  const a = (await choose.boundingBox())!, b = (await create.boundingBox())!;
  expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThan(2);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x);
  const result = panel.getByLabel('评估结果');
  const longResult = '结果甲 <需核对>，' + '这是一条测量自动换行的模拟评估说明。'.repeat(5);
  await result.fill(longResult);
  expect(await result.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await choose.selectOption('P003');
  await expect(panel.getByLabel('解除方案 P003')).toBeVisible();
  await expect(conditions.filter({ hasText: '结果甲' })).toHaveCount(0);
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await panel.getByText('保存分支', { exact: true }).click();
  await first.locator('[data-outcome="B3"] .pz-ref-open').click();
  await expect(conditions).toBeVisible();
  await expect(conditions.locator('dt')).toHaveText('所属分支');
  await expect(card).not.toContainText('适用条件');
  await expect(conditions).toContainText(/M001.*结果甲 <需核对>/);
  await expect(conditions.locator('input,textarea,select')).toHaveCount(0);
  await card.locator('.attribute-toggle').click();
  await expect(conditions).toBeVisible();
  await expect(card.locator('.cond-builder')).toHaveCount(0);
  await expect(card).not.toContainText('适用条件');
  await expect(conditions.locator('input,textarea,select')).toHaveCount(0);
  expect(digest((await download(page)).plans)).toEqual(digest(before.plans));
  await expectWidth(page);
  await card.locator('.attribute-toggle').click();
  const edit = first.locator('[data-outcome="B3"] .gap-row-btns').getByRole('button', { name: '编辑', exact: true });
  await edit.click();
  await expect(result).toHaveValue(longResult);
  await panel.getByLabel('评估结果').fill('取消的结果');
  await panel.getByText('取消', { exact: true }).click();
  await expect(conditions).toContainText('结果甲');
  await expect(conditions).not.toContainText('取消的结果');
  await edit.click();
  await panel.getByLabel('评估结果').fill('结果乙');
  await panel.getByText('保存分支', { exact: true }).click();
  await expect(conditions).toContainText('结果乙');
  await expect(conditions).not.toContainText('结果甲');
  await first.locator('[data-outcome="B3"]').getByLabel('移除分支').click();
  await expect(conditions.filter({ hasText: 'M001' })).toHaveCount(0);
  await anotherStage.locator('button.pz-stage-toggle').first().click();
  await anotherStage.locator('[data-outcome="B1"] .pz-ref-open').click();
  await expect(conditions).toContainText('M002');
  expect(digest(await download(page))).toBe(digest(before));
});

test('一个阶段一项决策，新增同号阶段单独关联方案，删除后保留方案库', async ({ page }) => {
  await go(page, 3);
  const phases = page.locator('[data-phase-id]');
  const initial = await download(page);
  await expect(page.locator('.pz-tab, #moduleName, .pz-tplsel')).toHaveCount(0);
  await expect(phases).toHaveCount(4);
  await expect(phases.locator('[data-task-handle],.phase-count')).toHaveCount(0);
  expect(await phases.getByLabel('阶段序号').evaluateAll(rows => rows.map(r => (r as HTMLInputElement).value))).toEqual(['1','1','1','1']);
  await expect(page.locator('[data-add-task],.task-add,[data-extra-decision]:visible,[data-merge-phase]:visible')).toHaveCount(0);
  await expect(page.locator('#stage-order-help')).toContainText('同号并行');
  await page.locator('.pz-stage-add').click();
  const next = phases.last();
  await expect(next.locator('.pz-stage')).toHaveAttribute('data-view', 'pinned');
  await next.getByLabel('阶段名称').fill('新阶段');
  await next.getByLabel('引用方案卡').selectOption('P001');
  await next.getByLabel('阶段序号').fill('1');
  await next.getByLabel('阶段序号').press('Enter');
  await next.locator('.stage-advanced summary').click();
  await expect(next.locator('.stage-advanced')).not.toContainText('另记一项独立决策');
  await expect(phases.locator('[data-extra-decision],[data-merge-phase],[data-task-handle],.treatment-task')).toHaveCount(0);
  const result = await download(page);
  expect(result.treatment_stages.map(g => g.tasks.length)).toEqual([1,1,1,1,1]);
  expect(result.treatment_stages.map(g => g.order)).toEqual([1,1,1,1,1]);
  expect(result.paths[0].stages.at(-1)?.plan_ids).toEqual(['P001']);
  expect(result.plans).toEqual(initial.plans);
  page.once('dialog', dialog => dialog.dismiss());
  await next.locator('.stage-remove').click();
  expect(await download(page)).toEqual(result);
  page.once('dialog', dialog => dialog.accept());
  await next.locator('.stage-remove').click();
  await expect(phases).toHaveCount(4);
  expect((await download(page)).plans).toEqual(initial.plans);
  await expectWidth(page);
});

test('按序号自动排序，输入未确认时不移动，同号保持原有相对位置', async ({ page }) => {
  await go(page, 3);
  const phases = page.locator('[data-phase-id]');
  const ids = () => phases.evaluateAll(rows => rows.map(row => row.getAttribute('data-phase-id')));
  const original = await download(page);
  const [a,b,c,d] = await ids();
  await expect(page.locator('[data-phase-handle],.stage-grip,[data-stop-stage],[data-move-target]')).toHaveCount(0);
  await expect(page.locator('#stage-order-help')).toContainText('按序号自动排序');
  const input = (id: string | null) => page.locator('[data-phase-id="'+id+'"] [data-stage-order]');
  await input(b).fill('12');
  expect(await ids()).toEqual([a,b,c,d]);
  await input(b).press('Enter');
  expect(await ids()).toEqual([a,c,d,b]);
  await input(a).fill('2');
  await input(a).press('Tab');
  expect(await ids()).toEqual([c,d,a,b]);
  await input(d).fill('2');
  await input(d).press('Enter');
  expect(await ids()).toEqual([c,d,a,b]);
  await input(b).fill('2');
  await input(b).press('Enter');
  expect(await ids()).toEqual([c,d,a,b]);
  const result = await download(page);
  expect(result.treatment_stages.map(g => g.id)).toEqual(await ids());
  expect(result.treatment_stages.map(g => g.order)).toEqual([1,2,2,2]);
  expect(result.plans).toEqual(original.plans);
  await expectWidth(page);
});

test('空白阶段和新建方案保持展开', async ({ page }) => {
  await go(page, 3);
  const rows = page.locator('.pz-stage');
  await page.locator('.pz-stage-add').click();
  await expect(rows.last()).toHaveAttribute('data-view', 'pinned');
  await expect(rows.last().locator('.stage-action-bar button')).toHaveText(['＋ 条件分支']);
  const refs = rows.last().locator('.stage-ref-field');
  await expect(refs.getByLabel('引用方案卡')).toBeVisible();
  await refs.getByRole('button', { name: '＋ 新建并关联方案' }).click();
  const card = rows.last().locator('#card-P006');
  await expect(card).toBeVisible();
  await card.locator('.rx-name-inp').fill('合成方案');
  await card.getByText('药物治疗', { exact: true }).click();
  await card.getByText('+ 添加药物', { exact: true }).click();
  await card.getByLabel('药物名称', { exact: true }).fill('测试名称');
  await card.getByText('按药物补充', { exact: true }).click();
  await card.getByLabel('测试名称 · 基线补充').fill('测试基线');
  await card.getByLabel('测试名称 · 监测补充').fill('测试监测');
  await card.locator('.patient-fields summary').first().click();
  await card.getByText('✎ 编辑安全管理', { exact: true }).click();
  await card.getByText('按方案或药物补充处置', { exact: true }).click();
  await expect(card.locator('.patient-fields [data-profile-key]')).toHaveCount(0);
  await card.locator('.sm-add').click();
  await card.locator('.sm-item textarea').first().fill('测试条目');
  const plan = (await download(page)).plans.at(-1)!;
  expect(plan.safety_cases?.['drug-1']).toEqual({ baseline: '测试基线', monitor: '测试监测' });
  expect(plan.safety_notes).toHaveLength(1);
  await page.locator('[data-template-group="手术治疗"]').click();
  await page.locator('.tpl-item:visible').first().click();
  const latest = (await download(page)).plans.at(-1)!;
  expect(latest.plan_type).toBe('手术治疗');
  expect(latest.id).toBe('P007');
  await expectWidth(page);
});

test('各阶段独立保存方案关系，其他阶段引用不改写方案顺序', async ({ page }) => {
  await go(page, 3);
  const source = page.locator('.pz-stage').first();
  await source.locator('.pz-stage-toggle').click();
  // 分属不同结果的两张方案不能直接配对。先让同一结果有两个候选方案。
  const result = source.locator('[data-outcome="B1"]').first();
  await expect(result.locator('[data-stage-plan-rels]')).toHaveCount(0);
  await source.locator('[data-stage-ref-picker]').selectOption('gap:M001:B1/P003');
  await result.getByRole('button', { name: '＋ 方案关系' }).click();
  const form = result.locator('[data-rel-form]');
  await expect(form.locator('.group-members input:checked')).toHaveCount(2);
  await form.locator('.pz-rel-param').fill('合成关系');
  await form.locator('button[onclick^="saveStagePlanRelation"]').click();
  await expect(form).toHaveCount(0);
  const first = await download(page);
  expect(first.paths[0].relations).toMatchObject([{ missing_id: 'M001', outcome_id: 'B1',
    plan_ids: first.paths[0].stages[0].decisions[0].branches[0].plan_ids }]);
  expect(first.paths[0].relations[0]).not.toHaveProperty('from');
  expect(first.paths[0].relations[0]).not.toHaveProperty('to');
  await page.locator('.pz-stage-add').click();
  const last = page.locator('.pz-stage').last();
  await last.locator('[data-stage-ref-picker]').selectOption('P004');
  await last.locator('[data-use-id="P004"]').click();
  await expect(page.locator('[data-inline-plan] .rx-card')).toHaveAttribute('id', 'card-P004');
  const next = await download(page);
  expect(next.paths[0].relations).toEqual(first.paths[0].relations);
  expect(digest(next.plans)).toBe(digest(first.plans));
  await expectWidth(page);
});

test('改号后重新进入可撤销，保留原有阶段的名称、分支和方案', async ({ page }) => {
  await go(page, 3);
  const original = await download(page);
  const first = page.locator('[data-phase-id]').first();
  const id = await first.getAttribute('data-phase-id');
  const order = first.getByLabel('阶段序号');
  await order.fill('10');
  await order.press('Enter');
  await expect(page.locator('[data-phase-id]').last()).toHaveAttribute('data-phase-id', id!);
  await go(page, 2);
  await go(page, 3);
  await expect(page.locator('[data-phase-id]').last()).toHaveAttribute('data-phase-id', id!);
  await page.getByRole('button', { name: '撤销改号' }).click();
  expect(await download(page)).toEqual(original);
});
