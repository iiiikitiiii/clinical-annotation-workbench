import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fixture } from './draft-fixture.cjs';

const url = 'https://annotation.test/';
const root = resolve(import.meta.dirname, '..');
const text = (page: Page) => page.locator('[data-fact-field="text"]').first();
const saved = (page: Page) => expect(page.locator('.draft-status')).toContainText('已保存');
const steps = (page: Page, n: number) => page.locator('#stepsTop button').nth(n - 1).click();

async function setup(context: BrowserContext) {
  const store = await fixture();
  let writes = 0;
  const faults = { read: false, lost: false, denied: false };
  // No Internet access. Route only the UI bundle and our synthetic reports,
  // with API requests passed through the real loopback draft handler.
  await context.route('**/*', async route => {
    const request = route.request();
    if (!request.url().startsWith(url)) return route.abort();
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/annotation-drafts/')) {
      const method = request.method();
      if (method === 'GET' && faults.read) return route.fulfill({ status: 503, json: {} });
      if (method === 'PUT') {
        writes++;
        if (faults.denied) return route.fulfill({ status: 403, json: {} });
      }
      const response = await fetch(store.origin + path, {
        method, headers: { ...store.headers, 'X-Annotation-Draft': request.headers()['x-annotation-draft'] ?? '' },
        body: request.postData(),
      });
      const body = await response.text();
      if (method === 'PUT' && faults.lost) {
        faults.lost = false;
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
      }
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body });
    }
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: readFileSync(resolve(root, '标注工作台.html')) });
    if (!/^\/(?:assets\/(?:loader\.js|workbench\.(?:js|css)|editors\.js)|catalog\.json|metadata\/case9[12]\.json|cases\/case9[12]\/SRC-01\.html)$/.test(path)) {
      return route.fulfill({ status: 404 });
    }
    const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' :
      path.endsWith('.html') ? 'text/html' : 'application/json';
    const file = resolve(path.startsWith('/assets/') ? root : store.root, path.slice(1));
    return route.fulfill({ contentType: type, body: readFileSync(file) });
  });
  return { ...store, faults, writes: () => writes };
}

async function download(page: Page, button: string) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: button, exact: true }).click();
  const file = await pending;
  const result = JSON.parse(readFileSync(await file.path(), 'utf8'));
  await file.delete();
  return result;
}

test('已有问题可先于方案填写，同一问题可关联多张卡，改名、删除、折叠和刷新不串项', async ({ page, context }) => {
  const f = await setup(context);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(url);
    await steps(page, 3);
    const issues = page.getByRole('region', { name: '已有不良反应及合并症处置' });
    const treatment = page.getByRole('region', { name: '针对肿瘤的治疗方案' });
    await expect(treatment.locator('.pz-editor')).toBeVisible();
    const add = issues.getByRole('button', { name: '+ 添加问题' });
    const first = issues.getByRole('group', { name: '已有问题 C001' });
    const second = issues.getByRole('group', { name: '已有问题 C002' });
    const plans = first.getByRole('combobox', { name: '关联方案 C001' });
    const initial = await download(page, '导出 JSON');
    await add.click();
    await expect(first.getByLabel('已有问题', { exact: true })).toBeFocused();
    await expect(first.getByRole('textbox')).toHaveCount(3);
    await expect(first).toContainText('暂无已建方案');
    expect(await download(page, '导出 JSON')).toEqual(initial);
    await first.getByLabel('已有问题', { exact: true }).fill('合成问题甲');
    await first.getByLabel('处置措施').fill('处置甲');
    await first.getByLabel('后续管理').fill('后续甲');
    await add.click();
    await second.getByLabel('已有问题', { exact: true }).fill('合成问题乙');
    const expected = [
      { id: 'C001', problem: '合成问题甲', action: '处置甲', management: '后续甲', plan_ids: [] },
      { id: 'C002', problem: '合成问题乙', action: '', management: '', plan_ids: [] },
    ];
    expect(await download(page, '导出 JSON')).toEqual({ ...initial, existing_issues: expected });
    await page.locator('.tpl-item').filter({ hasText: 'TCbHP' }).click();
    const stage = treatment.locator('.pz-stage').first();
    await stage.locator('button.pz-stage-toggle').click();
    await stage.getByRole('button', { name: '＋ 新建并关联方案' }).click();
    const card = page.locator('#card-P002');
    const original = await download(page, '导出 JSON');
    await plans.selectOption('P001');
    await expect(plans.locator('option[value="P001"]')).toHaveCount(0);
    await plans.selectOption('P002');
    await expect(plans).toHaveCount(0);
    await expect(first.getByRole('button', { name: /P002 · 未命名方案/ })).toBeFocused();
    await first.getByRole('button', { name: '解除关联 P001' }).click();
    await expect(plans).toBeFocused();
    await plans.selectOption('P001');
    await first.getByRole('button', { name: /P002 · 未命名方案/ }).click();
    await expect(card.locator('[data-close-plan]')).toBeVisible();
    const name = '合成方案名称'.repeat(11);
    await card.locator('.rx-name-inp').fill(name);
    await expect(first.getByRole('button', { name: 'P002 · ' + name })).toBeVisible();
    await first.locator('.care-toggle').click();
    await expect(first.getByLabel('后续管理')).toBeHidden();
    await expect(first.locator('.care-toggle')).toContainText('关联 2 个方案');
    await expect(second.getByLabel('已有问题', { exact: true })).toHaveValue('合成问题乙');
    const linked = await download(page, '导出 JSON');
    expect(linked.existing_issues).toEqual([{ ...expected[0], plan_ids: ['P002', 'P001'] }, expected[1]]);
    expect(linked.paths).toEqual(original.paths);
    expect(linked.plans[0]).toEqual(original.plans[0]);
    await expect.poll(async () => (await (await f.api('case91')).json()).draft?.annotations.plans[1]?.text).toBe(name);
    await saved(page);
    await page.reload();
    await steps(page, 3);
    expect(await download(page, '导出 JSON')).toEqual(linked);
    await expect(first.getByLabel('处置措施')).toHaveValue('处置甲');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await first.getByRole('button', { name: 'P002 · ' + name }).click();
    page.once('dialog', d => d.accept());
    await card.locator('.rx-hd > button.danger').click();
    await expect(card).toHaveCount(0);
    await expect(first.getByRole('button', { name: '解除关联 P002' })).toHaveCount(0);
    const after = await download(page, '导出 JSON');
    expect(after.existing_issues).toEqual([{ ...expected[0], plan_ids: ['P001'] }, expected[1]]);
    const remove = first.getByRole('button', { name: '删除已有问题 C001' });
    page.once('dialog', d => d.dismiss());
    await remove.click();
    await expect(first).toBeVisible();
    page.once('dialog', d => d.accept());
    await remove.click();
    await expect(first).toHaveCount(0);
    expect(await download(page, '导出 JSON')).toEqual({ ...after, existing_issues: [expected[1]] });
    await add.click();
    await expect(issues.locator('#care-problem-C003')).toBeFocused();
    await issues.getByRole('button', { name: '删除已有问题 C003' }).click();
    await expect.poll(async () => (await (await f.api('case91')).json()).draft.counters.issue).toBe(3);
    await page.reload();
    await steps(page, 3);
    await add.click();
    await expect(issues.locator('#care-problem-C004')).toBeFocused();
    await expect(second.getByLabel('已有问题', { exact: true })).toHaveValue('合成问题乙');
    expect(errors).toEqual([]);
  } finally { await f.dispose(); }
});

test('共享草稿从三个步骤恢复，切换病例先保存，分支草稿与正式导出分开', async ({ page, context }) => {
  const f = await setup(context);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(url);
    await expect(text(page)).toHaveValue('测试事实 case91');
    await expect(page.locator('.draft-status')).toContainText('自动保存已开启');
    await steps(page, 2);
    await steps(page, 3);
    await steps(page, 1);
    await page.waitForTimeout(800);
    expect(f.writes()).toBe(0);
    await text(page).fill('尚未确认的修改');
    await page.getByLabel('切换病例').selectOption('case92');
    await expect(text(page)).toHaveValue('测试事实 case92');
    await page.getByRole('button', { name: '上一例' }).click();
    await expect(text(page)).toHaveValue('尚未确认的修改');
    await saved(page);
    const row = await (await f.api('case91')).json();
    expect(row.draft.version).toBe(5);
    expect(row.draft.annotations.judgments).toMatchObject([
      { id: 'J001', category: '目前诊断', fixed: true },
      { id: 'J002', category: '前序治疗', fixed: true },
      { id: 'J003', category: '下一治疗阶段', fixed: true },
    ]);
    expect(row.draft.facts[0].action).toBe('pending');
    expect(row.draft.review.drafts[0][1].text).toBe('尚未确认的修改');
    expect(row.draft.reports).toBeUndefined();
    expect((await (await f.api('case92')).json()).draft).toBeNull();
    await steps(page, 2);
    await page.locator('#judgment-J001').fill('合成临床结论');
    await page.getByRole('button', { name: '下一条 →', exact: true }).click();
    await page.locator('#judgment-J002').fill('合成前序治疗');
    await page.getByRole('button', { name: '下一条 →', exact: true }).click();
    await page.locator('#judgment-J003').fill('合成下一治疗阶段');
    await steps(page, 3);
    const first = page.locator('.pz-stage').first();
    await first.locator('.pz-stage-toggle').click();
    await first.locator('.pz-stage-name').fill('合成治疗阶段');
    await first.locator('[onclick^="openStageBranchPicker"]').click();
    await page.getByLabel('新待补充事项名称').fill('合成条件来源');
    await page.getByRole('button', { name: '新建待补充事项并设分支' }).click();
    const value = first.locator('[data-gap-editor] [data-gap-cond-value]');
    await value.fill('尚未确认的分支条件');
    await expect.poll(async () => (await (await f.api('case91')).json()).draft.gap?.edit.branch.groups[0][0].value).toBe('尚未确认的分支条件');
    await saved(page);
    const before = await download(page, '导出 JSON');
    expect(before.paths[0].stages[0].decisions ?? []).toHaveLength(0);
    expect(before.judgments[0].text).toBe('合成临床结论');
    await page.reload();
    await expect(text(page)).toHaveValue('尚未确认的修改');
    await steps(page, 2);
    await expect(page.locator('#workspace > .review-card:visible')).toHaveCount(1);
    await expect(page.getByLabel('选择标注条目')).toHaveValue('card-J001');
    await expect(page.locator('#judgment-J001')).toHaveValue('合成临床结论');
    await page.getByRole('button', { name: '查看全部', exact: true }).click();
    await expect(page.locator('#judgment-J002')).toHaveValue('合成前序治疗');
    await expect(page.locator('#judgment-J003')).toHaveValue('合成下一治疗阶段');
    await expect(page.locator('#pending-items')).toHaveValue('1、合成条件来源');
    await expect(page.locator('.judgment-card .hd button, .judgment-card [aria-label="判断类别"]')).toHaveCount(0);
    await steps(page, 3);
    await expect(first.locator('.pz-stage-name')).toHaveValue('合成治疗阶段');
    await expect(value).toHaveValue('尚未确认的分支条件');
    expect(await download(page, '导出 JSON')).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await f.dispose(); }
});

test('待补充事项整框编辑、删行重排、分支跳转和刷新后，M 引用与原有说明不变', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await expect(text(page)).toHaveValue('测试事实 case91');
    const draft = await page.evaluate(() => JSON.parse(window.annotationEditor.captureDraft()));
    const { material_hash } = await (await f.api('case91')).json();
    const original = { id: 'M007', item: '合成项目', insufficiency: '资料未提供', decisionImpact: '核对阶段' };
    draft.annotations.missingInformation = [original];
    draft.counters.missing = 7;
    const response = await f.api('case91', { case_id: 'case91', material_hash, request_id: randomUUID(), base_revision: 0, draft });
    expect(response.status).toBe(200);
    await page.reload();
    await steps(page, 2);
    await page.getByLabel('选择标注条目').selectOption('card-J002');
    const section = page.locator('#workspace');
    await page.getByLabel('选择标注条目').selectOption('card-pending');
    await expect(page.locator('#card-J002')).toBeHidden();
    const entry = section.locator('#card-pending');
    const input = entry.getByRole('textbox');
    const start = '1、合成项目\n　资料不足：资料未提供\n　决策影响：核对阶段';
    await expect(input).toHaveValue(start);
    await expect(entry.locator('textarea,input,select')).toHaveCount(1);
    const originalExport = (await download(page, '导出 JSON')).missing_information;
    expect(originalExport).toEqual([{ id: 'M007', item: original.item, insufficiency: original.insufficiency,
      decision_impact: original.decisionImpact }]);
    expect(f.writes()).toBe(0);
    await input.fill(start + '\n2. 临时项目\n3、需要核对的记录');
    await expect(input).toHaveValue(start + '\n2、临时项目\n3、需要核对的记录');
    await input.fill(start + '\n3、需要核对的记录');
    await expect(input).toHaveValue(start + '\n2、需要核对的记录');
    await entry.locator('summary').first().click();
    await expect(entry.locator('textarea').first()).toBeHidden();
    await steps(page, 3);
    const stage = page.locator('.pz-stage').first();
    await stage.locator('.pz-stage-toggle').click();
    await stage.locator('[onclick^="openStageBranchPicker"]').click();
    const choices = stage.getByLabel('选择第 2 步待补充事项');
    await expect(choices.locator('option')).toHaveText(['选择已记录的待补充事项…', 'M007 · 合成项目', 'M009 · 需要核对的记录']);
    await choices.selectOption('M009');
    await stage.getByText('按此事项添加分支', { exact: true }).click();
    await stage.locator('[data-gap-cond-value]').fill('符合测试要求');
    await stage.getByRole('button', { name: '保存分支' }).click();
    await stage.locator('.gap-link-title').filter({ hasText: 'M009' }).click();
    await expect(page.getByLabel('选择标注条目')).toHaveValue('card-pending');
    await expect(input).toBeFocused();
    expect(await input.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('需要核对的记录');
    await page.keyboard.insertText('修改后的项目名称');
    await expect(input).toHaveValue(start + '\n2、修改后的项目名称');
    page.once('dialog', async d => { expect(d.message()).toContain('M009'); await d.dismiss(); });
    await input.fill(start);
    await expect(input).toHaveValue(start + '\n2、修改后的项目名称');
    await saved(page);
    await expect.poll(async () => (await (await f.api('case91')).json()).draft.annotations.missingInformation)
      .toEqual([original, { id: 'M009', item: '修改后的项目名称', insufficiency: '', decisionImpact: '' }]);
    await page.reload();
    await steps(page, 2);
    await expect(page.locator('#judgment-J001')).toBeVisible();
    await expect(entry).toBeHidden();
    await page.getByLabel('选择标注条目').selectOption('card-pending');
    await expect(input).toHaveValue(start + '\n2、修改后的项目名称');
    const exported = await download(page, '导出 JSON');
    expect(exported.missing_information).toEqual([...originalExport,
      { id: 'M009', item: '修改后的项目名称', insufficiency: '', decision_impact: '' }]);
    expect(exported.paths[0].stages[0].decisions[0].missing_id).toBe('M009');
    await input.fill('在开头新增\n' + start + '\n2、修改后的项目名称');
    await expect(input).toHaveValue('1、在开头新增\n' + start.replace('1、', '2、') + '\n3、修改后的项目名称');
    const moved = await download(page, '导出 JSON');
    expect(moved.missing_information.map((item: { id: string }) => item.id)).toEqual(['M010', 'M007', 'M009']);
    expect(moved.paths[0].stages[0].decisions[0].missing_id).toBe('M009');
    await steps(page, 3);
    await expect(stage).toContainText('修改后的项目名称');
  } finally { await f.dispose(); }
});

test('单框输入法组字完成再编号，清空内容后不导出，第三页新增同步且刷新后不重号', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 2);
    await page.getByRole('button', { name: '填写待补充事项' }).click();
    const input = page.locator('#pending-items');
    await expect(input).toBeFocused();
    const ime = await context.newCDPSession(page);
    await ime.send('Input.imeSetComposition', { text: 'hedui', selectionStart: 5, selectionEnd: 5 });
    await expect(input).toHaveValue('hedui');
    await ime.send('Input.insertText', { text: '核对报告' });
    await expect(input).toHaveValue('1、核对报告');
    await input.press('Enter');
    await ime.send('Input.imeSetComposition', { text: 'yongyao', selectionStart: 7, selectionEnd: 7 });
    await ime.send('Input.insertText', { text: '用药史' });
    await expect(input).toHaveValue('1、核对报告\n2、用药史');
    await ime.detach();
    await input.fill('');
    await expect(input).toHaveValue('');
    expect((await download(page, '导出 JSON')).missing_information).toBeUndefined();
    await steps(page, 3);
    const stage = page.locator('.pz-stage').first();
    await stage.locator('.pz-stage-toggle').click();
    await stage.locator('[onclick^="openStageBranchPicker"]').click();
    await stage.getByLabel('新待补充事项名称').fill('核对合成材料');
    await stage.getByRole('button', { name: '新建待补充事项并设分支' }).click();
    await steps(page, 2);
    await expect(input).toHaveValue('1、核对合成材料');
    await input.fill('1、核对合成材料\n2、补充说明');
    await saved(page);
    await page.reload();
    await steps(page, 2);
    await page.getByRole('button', { name: '填写待补充事项' }).click();
    await expect(input).toHaveValue('1、核对合成材料\n2、补充说明');
    expect((await download(page, '导出 JSON')).missing_information).toMatchObject([
      { id: 'M003', item: '核对合成材料' }, { id: 'M004', item: '补充说明' },
    ]);
  } finally { await f.dispose(); }
});

test('诊断框追加已标注的内容，改选、刷新及引用保持一致，空白待补充事项可跳过', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 2);
    const card = page.locator('#card-J001');
    const diagnosis = card.locator('#judgment-J001');
    const gap = page.locator('#card-pending');
    await expect(gap).toBeHidden();
    await page.getByLabel('选择标注条目').selectOption('card-pending');
    await expect(gap).toBeVisible();
    await expect(gap.locator('.todo-badge, .req, [aria-required=true]')).toHaveCount(0);
    await expect(gap.getByText('选填', { exact: true })).toBeVisible();
    await page.getByLabel('选择标注条目').selectOption('card-J001');
    await diagnosis.fill('合成诊断');
    await card.getByLabel('分期类型').selectOption('pTNM');
    await card.getByLabel('T', { exact: true }).selectOption('T1a');
    await expect(diagnosis).toHaveValue('合成诊断 · pT1a');
    await card.getByLabel('T', { exact: true }).selectOption('T2');
    await card.getByLabel('病理类型').selectOption('黏液癌');
    await card.getByLabel('分子分型').selectOption('三阴性');
    const expected = '合成诊断 · pT2 · 黏液癌 分子分型 三阴性';
    await expect(diagnosis).toHaveValue(expected);
    await card.getByRole('button', { name: '添加分期' }).click();
    await card.getByLabel('N', { exact: true }).last().selectOption('N0');
    await expect(diagnosis).toHaveValue(expected.replace('pT2', 'pT2 / N0'));
    await card.getByRole('button', { name: '移除第 2 条分期' }).click();
    await expect(diagnosis).toHaveValue(expected);
    await expect(card.locator('.todo-badge')).toBeVisible();
    await page.locator('#factList [data-fact-id="F001"]').click();
    await card.locator('.jc-choice').filter({ hasText: '明确' }).click();
    await expect(card.locator('.done-badge')).toBeVisible();
    await saved(page);
    await page.reload();
    await steps(page, 2);
    await expect(diagnosis).toHaveValue(expected);
    await expect(page.locator('.missing-info-card')).toHaveCount(1);
    expect((await (await f.api('case91')).json()).draft.annotations.missingInformation).toEqual([]);
    await expect(card.locator('.done-badge')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await steps(page, 3);
    const first = page.locator('.pz-stage').first();
    await first.locator('.pz-stage-toggle').click();
    await first.getByLabel('关联临床结论', { exact: true }).selectOption('J001');
    await expect(first.locator('[data-stage-judgment="J001"]')).toContainText(expected);
    await page.locator('.tpl-item').filter({ hasText: 'TCbHP' }).click();
    const plan = page.locator('#card-P001');
    await plan.locator('.patient-fields > summary').click();
    await plan.getByRole('button', { name: /编辑证据/ }).click();
    await plan.getByLabel('选择依据判断').selectOption('J001');
    const data = await download(page, '导出 JSON');
    expect(data.judgments[0]).toMatchObject({
      id: 'J001', text: expected, diagnosis_summary: expected, fact_ids: ['F001'],
      stage_records: [{ type: 'pTNM', t: 'T2', m: '待确认' }],
      subtype_records: [{ molecular: '三阴性', pathology: '黏液癌' }],
    });
    expect(data.missing_information).toBeUndefined();
    expect(data.paths[0].stages[0].judgment_ids).toEqual(['J001']);
    expect(data.plans[0].judgment_ids).toEqual(['J001']);
    await saved(page);
  } finally { await f.dispose(); }
});

test('已标注的预后仅在自定义卡恢复，拒绝旧版、错误类别及已移除的病理值', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 2);
    const current = '浸润性癌（非特殊型）';
    const picker = page.locator('#card-J001').getByLabel('病理类型', { exact: true });
    await expect(picker.locator('option[value="浸润性导管癌"]')).toHaveCount(0);
    await picker.selectOption(current);
    await page.getByRole('button', { name: '+ 添加临床结论' }).click();
    await page.locator('#gap-category-J004').selectOption('预后');
    await page.locator('#judgment-J004').fill('合成预后');
    await saved(page);
    const before = await (await f.api('case91')).json();
    const submit = (draft: typeof before.draft) => f.api('case91', {
      case_id: 'case91', material_hash: before.material_hash, request_id: randomUUID(), base_revision: before.revision, draft,
    });
    const wrongRole = structuredClone(before.draft);
    wrongRole.annotations.judgments[0].category = '预后';
    const wrongValue = structuredClone(before.draft);
    wrongValue.annotations.judgments[0].clinicalByCancer['乳腺癌'].subtype[0].pathology = '浸润性导管癌';
    for (const bad of [{ ...before.draft, version: 4 }, wrongRole, wrongValue]) {
      expect((await submit(bad)).status).toBe(422);
    }
    expect(await (await f.api('case91')).json()).toEqual(before);
    await page.reload();
    await steps(page, 2);
    await expect(page.locator('.judgment-card')).toHaveCount(4);
    await expect(page.locator('.judgment-card select[aria-label="判断类别"]')).toHaveCount(1);
    await expect(page.locator('#card-J004')).toBeHidden();
    await page.getByLabel('选择标注条目').selectOption('card-J004');
    await expect(page.locator('#gap-category-J004')).toHaveValue('预后');
    await expect(page.locator('#judgment-J004')).toHaveValue('合成预后');
    await expect(picker).toHaveValue(current);
    const data = await download(page, '导出 JSON');
    expect(data.judgments).toMatchObject([
      { id: 'J001', category: '目前诊断', subtype_records: [{ pathology: current }] },
      { id: 'J004', category: '预后', text: '合成预后' },
    ]);
    // A stale service response must stop initialization instead of loading a fresh editable case.
    const writes = f.writes();
    await page.route('**/api/annotation-drafts/case91', route => route.fulfill({
      json: { ...before, draft: { ...before.draft, version: 4 } },
    }));
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('共享草稿内容或版本异常');
    await expect(page.locator('#workspace')).toHaveCount(0);
    expect(f.writes()).toBe(writes);
  } finally { await f.dispose(); }
});

test('多选判断依据与方案出处按顺序保存，刷新、移除和导出互不串用', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 2);
    const card = page.locator('#card-J001');
    const bulk = card.locator('.jb-multi');
    const rows = card.locator('.jb-source');
    const superseded = /CSBrS 2022|乳腺癌.*2024/;
    await expect(page.locator('#guideList')).not.toContainText(superseded);
    await expect(card.locator('[data-reference-picker]')).not.toContainText(superseded);
    await bulk.locator('summary').click();
    await expect(bulk.getByRole('checkbox', { name: superseded })).toHaveCount(0);
    const joint = bulk.getByRole('checkbox', { name: /中国抗癌协会与中华医学会肿瘤学分会.*2027年版精要本/ });
    await joint.check();
    await bulk.getByRole('button', { name: '取消' }).click();
    expect((await download(page, '导出 JSON')).judgments).toEqual([]);
    await bulk.locator('summary').click();
    await expect(joint).not.toBeChecked();
    await joint.check();
    await bulk.getByRole('checkbox', { name: /CSCO.*乳腺癌诊疗指南 2026/ }).check();
    await bulk.getByRole('checkbox', { name: /AJCC/ }).check();
    await bulk.getByRole('button', { name: '添加所选（3）' }).click();
    await expect(rows).toHaveCount(3);
    await rows.nth(0).getByLabel('章节 / 条款').fill('甲');
    await rows.nth(1).getByLabel('章节 / 条款').fill('乙');
    await rows.nth(2).getByLabel('章节 / 条款').fill('丙');
    await bulk.locator('summary').click();
    await expect(joint).toBeDisabled();
    await bulk.getByRole('button', { name: '取消' }).click();
    await card.getByRole('button', { name: '＋ 再加一条依据' }).click();
    await rows.last().getByLabel('判断依据资料类型').selectOption('trial');
    await rows.last().getByLabel('试验名称 / 简称').fill('合成试验');
    await card.locator('.jb-actions').getByRole('button', { name: '收起', exact: true }).click();
    await expect(card.locator('.jb-preview a')).toHaveCount(3);
    await expect(card.locator('.jb-preview')).toContainText('合成试验');
    const before = (await download(page, '导出 JSON')).judgments[0];
    expect(before.basis).toEqual(before.bases[0]);
    expect(before.bases).toMatchObject([
      { type: 'guideline', location: '甲', name: expect.stringContaining('精要本') },
      { type: 'guideline', location: '乙', name: expect.stringContaining('2026') },
      { type: 'standard', location: '丙' }, { type: 'trial', name: '合成试验' },
    ]);
    await page.getByLabel('选择标注条目').selectOption('card-pending');
    await expect(page.locator('#card-pending .jb-multi')).toHaveCount(0);
    await steps(page, 3);
    await page.locator('.tpl-item').filter({ hasText: 'TCbHP' }).click();
    const plan = page.locator('#card-P001');
    await plan.locator('.attribute-toggle').click();
    await plan.getByRole('button', { name: '＋ 添加方案依据' }).click();
    await plan.locator('.jb-multi summary').click();
    await plan.getByRole('checkbox', { name: /中国抗癌协会与中华医学会肿瘤学分会.*2027年版精要本/ }).check();
    await plan.getByRole('checkbox', { name: /CSCO.*乳腺癌诊疗指南 2026/ }).check();
    await plan.getByRole('button', { name: '添加所选（2）' }).click();
    await expect(plan.getByLabel('指南原级别（选填）').first()).toHaveValue('');
    await plan.getByLabel('指南原级别（选填）').last().fill('合成级别');
    await plan.locator('.attribute-end button').click();
    await expect(plan.locator('.fixed-summary')).toContainText('指南原级别 合成级别');
    await expect(page.locator('.draft-status')).toContainText('已保存');
    const result = await download(page, '导出 JSON');
    expect(result.plans[0].bases).toMatchObject([
      { name: expect.stringContaining('2027年版精要本') },
      { name: expect.stringContaining('2026'), level: '合成级别' },
    ]);
    expect(result.plans[0].bases[0].level).toBeUndefined();
    expect(result.plans[0].evidence).toBeUndefined();
    expect(result.missing_information).toBeUndefined();
    await page.reload();
    await steps(page, 2);
    expect(await download(page, '导出 JSON')).toEqual(result);
    await expect(rows).toHaveCount(4);
    await card.getByRole('button', { name: '移除第 1 条判断依据' }).click();
    await card.getByRole('button', { name: '移除第 3 条判断依据' }).click();
    const modified = (await download(page, '导出 JSON')).judgments[0];
    expect(modified.bases).toEqual(before.bases.slice(1, 3));
    expect(modified.basis).toEqual(before.bases[1]);
    await card.getByRole('button', { name: '移除第 2 条判断依据' }).click();
    await saved(page);
    await page.reload();
    await steps(page, 2);
    const single = (await download(page, '导出 JSON')).judgments[0];
    expect(single.bases).toBeUndefined();
    expect(single.basis).toEqual(before.bases[1]);
    await card.getByRole('button', { name: '移除依据' }).click();
    expect((await download(page, '导出 JSON')).judgments).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  } finally { await f.dispose(); }
});

test('方案基线和治疗期间监测分开保存，按药物补充可恢复，删药后不转移给其他药物', async ({ page, context, isMobile }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    await page.locator('.tpl-item').filter({ hasText: 'TCbHP' }).click();
    const card = page.locator('#card-P001');
    const exported = async () => (await download(page, '导出 JSON')).plans[0];
    const initial = await exported();
    const common = card.locator('[data-profile-key="plan"]');
    const one = card.locator('[data-profile-key="drug-1"]');
    const two = card.locator('[data-profile-key="drug-2"]');
    await card.locator('.attribute-toggle').click();
    await expect(common.getByLabel('基线核对')).toHaveValue(initial.safety_cases.plan.baseline);
    await expect(common.getByLabel('治疗期间监测')).toHaveValue(initial.safety_cases.plan.monitor);
    await common.getByLabel('基线核对').fill('方案治疗前');
    await common.getByLabel('治疗期间监测').fill('方案治疗中');
    await card.getByText('按药物补充', { exact: true }).click();
    const baseBox = (await one.getByLabel(/基线补充/).boundingBox())!;
    const monitorBox = (await one.getByLabel(/监测补充/).boundingBox())!;
    if (isMobile) expect(monitorBox.y).toBeGreaterThanOrEqual(baseBox.y + baseBox.height);
    else expect(Math.abs(baseBox.y - monitorBox.y)).toBeLessThan(2);
    await one.getByLabel(/基线补充/).fill('药甲治疗前');
    await two.getByLabel(/监测补充/).fill('药乙治疗中');
    await expect(one.getByLabel(/监测补充/)).toHaveValue('');
    await expect(two.getByLabel(/基线补充/)).toHaveValue('');
    expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await card.locator('.attribute-toggle').click();
    const summary = card.locator('.fixed-summary > div');
    await expect(summary.filter({ hasText: '基线核对' })).toContainText(/方案治疗前.*药甲治疗前/);
    await expect(summary.filter({ hasText: '基线核对' })).not.toContainText('治疗中');
    await expect(summary.filter({ hasText: '治疗期间监测' })).toContainText(/方案治疗中.*药乙治疗中/);
    await expect(summary.filter({ hasText: '治疗期间监测' })).not.toContainText('治疗前');
    const checks = { plan: { baseline: '方案治疗前', monitor: '方案治疗中' },
      'drug-1': { baseline: '药甲治疗前' }, 'drug-2': { monitor: '药乙治疗中' } };
    expect(await exported()).toEqual({ ...initial, safety_cases: checks });
    await saved(page);
    await page.reload();
    await steps(page, 3);
    await page.locator('[data-plan-source="P001"] button').click();
    await card.locator('.attribute-toggle').click();
    await expect(one.getByLabel(/基线补充/)).toBeVisible();
    await expect(one.getByLabel(/基线补充/)).toHaveValue('药甲治疗前');
    await expect(two.getByLabel(/监测补充/)).toHaveValue('药乙治疗中');
    await card.locator('.drug-box').first().getByText('删除', { exact: true }).click();
    await card.getByText('+ 添加药物', { exact: true }).click();
    await card.getByLabel('药物名称', { exact: true }).last().fill('药丙');
    await expect(one).toContainText('原关联药物已移除');
    await expect(card.getByLabel('药丙 · 基线补充')).toHaveValue('');
    await expect(two.getByLabel(/监测补充/)).toHaveValue('药乙治疗中');
    expect((await exported()).safety_cases).toEqual(checks);
  } finally { await f.dispose(); }
});

test('组合分支恢复后保留组内和组间逻辑，简化录入不覆盖已存条件', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    await page.locator('.tpl-item').filter({ hasText: 'TCbHP' }).click();
    await saved(page);
    const { draft, material_hash, revision } = await (await f.api('case91')).json();
    const rule = (value: string) => ({ field: 'M001', op: '等于', value, neg: false });
    draft.annotations.missingInformation = [{ id: 'M001', item: '合成事项', insufficiency: '', decisionImpact: '' }];
    draft.counters.missing = 1;
    draft.annotations.paths[0].stages[0].missingLinks = [{ missing_id: 'M001', seq: 1, branches: [
      { outcome_id: 'B1', condition: '条件甲 或 条件乙', groups: [[rule('条件甲')], [rule('条件乙')]], plan_ids: ['P001'] }
    ] }];
    const response = await f.api('case91', { case_id: 'case91', material_hash, request_id: randomUUID(), base_revision: revision, draft });
    expect(response.status).toBe(200);
    await page.reload();
    await steps(page, 3);
    const stage = page.locator('.pz-stage').first();
    const panel = stage.locator('[data-gap-editor]');
    const groups = panel.locator('.net-cond-group');
    const preview = panel.locator('[data-gap-cond-preview]');
    const conditions = page.locator('#card-P001 .case-conditions');
    const before = await download(page, '导出 JSON');
    await stage.locator('.pz-stage-toggle').click();
    await stage.locator('[data-outcome="B1"] .pz-ref-open').click();
    await expect(conditions.locator('dt')).toHaveText('所属分支');
    await expect(conditions.locator('input,select,textarea,[contenteditable]')).toHaveCount(0);
    await expect(conditions).toContainText('条件甲 或 条件乙');
    await stage.locator('[data-outcome="B1"] .gap-row-btns').getByText('编辑', { exact: true }).click();
    await expect(groups).toHaveCount(2);
    await groups.last().getByText('＋ 条件（且）', { exact: true }).click();
    await expect(groups.first().locator('[data-net-rule]')).toHaveCount(1);
    await expect(groups.last().locator('[data-net-rule]')).toHaveCount(2);
    await groups.last().getByLabel('条件来源', { exact: true }).last().selectOption('__manual');
    await groups.last().getByLabel('手动输入条件来源').fill('测试指标');
    await groups.last().getByLabel('实际结果值').last().fill('条件丙');
    await expect(preview).toHaveText(/条件甲.*或.*条件乙.*且.*测试指标.*条件丙/);
    expect(await download(page, '导出 JSON')).toEqual(before);
    await groups.last().getByText('移除此条件', { exact: true }).last().click();
    await groups.last().getByText('移除本组', { exact: true }).click();
    await expect(panel.getByLabel('评估结果')).toHaveValue('条件甲');
    await panel.getByText('取消', { exact: true }).click();
    expect(await download(page, '导出 JSON')).toEqual(before);
  } finally { await f.dispose(); }
});

test('手填阶段序号，同号阶段独立并行，异号按数值先后执行，刷新与导出保留原值', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    const rows = page.locator('[data-phase-id]');
    while (await rows.count() < 3) await page.locator('.pz-stage-add').click();
    const count = await rows.count();
    const initial = await download(page, '导出 JSON');
    const ids = initial.treatment_stages.map((s: {id:string}) => s.id);
    const first = page.locator('[data-stage-order="' + ids[0] + '"]');
    const second = page.locator('[data-stage-order="' + ids[1] + '"]');
    await second.fill('1');
    await second.press('Tab');
    await expect(second).toHaveValue('1');
    await expect(rows).toHaveCount(count);
    await expect(rows.locator('.treatment-phase-head,.treatment-task')).toHaveCount(0);
    const together = await download(page, '导出 JSON');
    expect(together.treatment_stages.slice(0, 2).map((s: {order:number}) => s.order)).toEqual([1, 1]);
    expect(together.paths[0].stages.slice(0, 2).every((s: {parallel_start?:boolean}) => s.parallel_start)).toBe(true);
    await first.fill('0');
    await first.press('Enter');
    await expect(first).toHaveValue('1');
    await second.fill('9');
    await second.press('Escape');
    await expect(second).toHaveValue('1');
    await first.fill('12');
    await first.press('Enter');
    await expect(first).toHaveValue('12');
    await expect(second).toHaveValue('1');
    await saved(page);
    const result = await download(page, '导出 JSON');
    expect(result.treatment_stages.at(-1)).toMatchObject({id:ids[0],order:12});
    expect(result.treatment_stages[0]).toMatchObject({id:ids[1],order:1});
    expect(result.paths[0].stages.at(-1)).toMatchObject({id:initial.paths[0].stages[0].id,order:12});
    expect(result.plans).toEqual(initial.plans);
    const order = () => rows.evaluateAll(elements => elements.map(el => el.getAttribute('data-phase-id')));
    const exported = result.treatment_stages.map((s: {id:string}) => s.id);
    expect(await order()).toEqual(exported);
    await page.reload();
    await steps(page, 3);
    expect(await order()).toEqual(exported);
    await expect(first).toHaveValue('12');
    await expect(second).toHaveValue('1');
    expect(await download(page, '导出 JSON')).toEqual(result);
    await expect(page.locator('.pz-lane input.phase-number').first()).toBeEditable();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await f.dispose(); }
});

test('默认展开阶段直接填方案，添加同号阶段后折叠和刷新保留各自决策', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    const title = '针对肿瘤的治疗方案';
    const area = page.getByRole('region', { name: title });
    const toggle = area.getByRole('button', { name: title });
    await expect(page.getByRole('heading', { name: title })).toHaveCount(1);
    await expect(area.locator('.pz-sum')).toHaveCount(1);
    await expect(area.locator('.pz-tab,#moduleName,.pz-tplsel')).toHaveCount(0);
    await expect(area.getByLabel('病例治疗场景')).toHaveValue('初诊评估');
    const initial = await download(page, '导出 JSON');
    const phases = area.locator('[data-phase-id]');
    const phase = phases.first();
    const summary = phase.locator('.stage-advanced summary').first();
    await expect(area.locator('[data-add-task],.task-add,[data-extra-decision]:visible,[data-merge-phase]:visible')).toHaveCount(0);
    await phase.locator('.pz-stage-toggle').click();
    await expect(phase.getByRole('button', { name: '＋ 新建并关联方案' })).toBeVisible();
    await summary.click();
    await expect(phase.locator('.stage-advanced')).not.toContainText('另记一项独立决策');
    await summary.click();
    expect(await download(page, '导出 JSON')).toEqual(initial);
    expect(f.writes()).toBe(0);
    await phase.getByRole('radio', { name: /方案明确/ }).click();
    await phase.getByLabel('阶段名称').fill('自建阶段');
    await area.locator('.pz-stage-add').click();
    const added = phases.last();
    await added.getByLabel('阶段名称').fill('并行阶段');
    await added.getByRole('radio', { name: /方向未定/ }).click();
    await added.getByLabel('阶段序号').fill('1');
    await added.getByLabel('阶段序号').press('Enter');
    await toggle.click();
    await expect(area.locator('#treatment-content')).toBeHidden();
    await toggle.click();
    await expect(phase.getByLabel('阶段名称')).toHaveValue('自建阶段');
    const after = await download(page, '导出 JSON');
    expect(after.treatment_stages).toHaveLength(initial.treatment_stages.length+1);
    expect(after.treatment_stages.every((g: {tasks:unknown[]}) => g.tasks.length === 1)).toBe(true);
    expect(after.paths[0].stages.find((s: {name:string}) => s.name === '自建阶段')).toMatchObject({order:1,decision_mode:'方案明确'});
    expect(after.paths[0].stages.find((s: {name:string}) => s.name === '并行阶段')).toMatchObject({order:1,decision_mode:'方向未定'});
    expect(after.plans).toEqual(initial.plans);
    await saved(page);
    await page.reload();
    await steps(page, 3);
    expect(await download(page, '导出 JSON')).toEqual(after);
    await expect(area.locator('[data-extra-decision], [data-task-handle], [data-merge-phase], .treatment-task')).toHaveCount(0);
    expect(await area.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  } finally { await f.dispose(); }
});

test('下方方案列表按阶段汇总，多处使用可切换场景，刷新后只保留本处修改', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    const list = page.getByRole('region', { name: '方案列表', exact: true });
    const entries = list.locator('[data-listed-plan]');
    const phase = page.locator('.pz-stage');
    const first = phase.first(), second = phase.nth(1);
    await expect(list).toContainText('暂无方案');
    expect(f.writes()).toBe(0);
    await page.locator('.tpl-item').filter({ hasText: 'TCbHP' }).click();
    const pending = list.locator('[data-listed-plan="P001"]');
    await expect(pending.locator('.plan-list-pending')).toHaveText('待关联');
    await expect(pending.locator('#card-P001')).toBeVisible();
    await pending.locator('[data-close-plan]').click();
    await expect(pending.locator('.plan-list-toggle')).toBeFocused();
    await first.locator('.pz-stage-toggle').click();
    await first.getByRole('button', { name: '＋ 新建并关联方案' }).click();
    const row = list.locator('[data-listed-plan="P002"]');
    const label = row.locator('.plan-list-toggle');
    const places = row.locator('.plan-list-places button');
    const name = '合成方案甲'.repeat(12);
    await first.locator('.rx-name-inp').fill(name);
    await first.locator('.attribute-end button').click();
    await expect(label).toContainText(name);
    await expect(entries).toHaveCount(2);
    await expect(entries.first()).toHaveAttribute('data-listed-plan', 'P002');
    await expect(entries.last()).toHaveAttribute('data-listed-plan', 'P001');
    await second.locator('.pz-stage-toggle').click();
    await second.getByLabel('引用方案卡').selectOption('P002');
    await expect(places).toHaveCount(2);
    await second.getByLabel('阶段名称').fill('后续复查');
    await expect(places.last()).toContainText('后续复查');
    await saved(page);
    const before = await download(page, '导出 JSON');
    const writes = f.writes();
    await page.getByRole('button', { name: '针对肿瘤的治疗方案' }).click();
    await label.click();
    const card = row.locator('#card-P002');
    await expect(card).toBeVisible();
    await expect(page.locator('.rx-card')).toHaveCount(1);
    await expect(page.locator('#treatment-content')).toBeHidden();
    const scene = card.getByLabel('本次治疗场景');
    const changeUse = card.getByLabel('切换方案引用位置');
    await expect(scene.locator('option:checked')).toHaveText('跟随阶段 · 初诊评估');
    await expect(scene).toHaveAccessibleDescription(/只影响这一次使用/);
    await changeUse.selectOption('1');
    await expect(changeUse).toHaveValue('1');
    expect(await download(page, '导出 JSON')).toEqual(before);
    expect(f.writes()).toBe(writes);
    await scene.selectOption('术后辅助');
    await card.getByLabel('推荐等级', { exact: true }).selectOption('2B');
    await changeUse.selectOption('0');
    await expect(scene).toHaveValue('');
    await expect(card.getByLabel('推荐等级', { exact: true })).toHaveValue('');
    await places.last().click();
    await expect(second.locator('#card-P002')).toBeVisible();
    await expect(second.getByLabel('本次治疗场景')).toHaveValue('术后辅助');
    await expect(second.locator('[data-use-id="P002"] [data-use-tier]')).toHaveText('2B');
    await expect(page.locator('.rx-card')).toHaveCount(1);
    await expect(label).toHaveAttribute('aria-expanded', 'false');
    await label.click();
    await expect(changeUse).toHaveValue('1');
    await expect(scene).toHaveValue('术后辅助');
    await expect(card.getByLabel('推荐等级', { exact: true })).toHaveValue('2B');
    const changed = await download(page, '导出 JSON');
    expect(changed.plans).toEqual(before.plans);
    expect(changed.paths[0].stages[0]).toEqual(before.paths[0].stages[0]);
    expect(changed.paths[0].stages[1].plan_uses).toMatchObject([{ plan_id: 'P002', scenario: '术后辅助', tier: '2B' }]);
    await saved(page);
    await page.reload();
    await steps(page, 3);
    expect(await download(page, '导出 JSON')).toEqual(changed);
    await expect(entries).toHaveCount(2);
    await label.click();
    await expect(scene).toHaveValue('');
    await changeUse.selectOption('1');
    await expect(scene).toHaveValue('术后辅助');
    await scene.selectOption('');
    await card.getByLabel('推荐等级', { exact: true }).selectOption('');
    expect(await download(page, '导出 JSON')).toEqual(before);
    await card.locator('[data-close-plan]').click();
    await expect(label).toBeFocused();
    expect(await list.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await pending.locator('.plan-list-toggle').click();
    await pending.getByRole('button', { name: '删除方案' }).click();
    await expect(entries).toHaveCount(1);
    await expect(row).toBeVisible();
    await saved(page);
  } finally { await f.dispose(); }
});

test('治疗任务内原位复用方案，按位置保存调整并整组关联', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    await expect(page.locator('.pz-tab')).toHaveCount(0);
    const first = page.locator('.pz-stage').nth(0), second = page.locator('.pz-stage').nth(1);
    await first.locator('button.pz-stage-toggle').click();
    await first.getByRole('radio', { name: /方案明确/ }).click();
    const create = async (id: string) => {
      await first.getByRole('button', { name: '＋ 新建并关联方案' }).click();
      const card = first.locator('#card-' + id);
      await card.locator('.rx-name-inp').fill('模拟方案' + id);
      await card.locator('.attribute-end button').click();
      return card;
    };
    const card = await create('P001');
    await card.getByLabel('推荐等级', { exact: true }).selectOption('1A');
    await card.getByLabel('个体化调整').fill('第一阶段调整');
    await second.locator('button.pz-stage-toggle').click();
    await second.getByLabel('引用方案卡', { exact: true }).selectOption('P001');
    await second.locator('[data-use-id="P001"]').click();
    await expect(second.getByLabel('个体化调整')).toHaveValue('');
    await second.getByLabel('推荐等级', { exact: true }).selectOption('2B');
    await second.getByLabel('切换方案引用位置').selectOption('0');
    await expect(card.getByLabel('个体化调整')).toHaveValue('第一阶段调整');
    await expect(card.getByLabel('推荐等级', { exact: true })).toHaveValue('1A');
    await expect(first.locator('[data-stage-plan-rels]')).toHaveCount(0);
    await create('P002');
    await create('P003');
    await first.getByRole('button', { name: '＋ 方案关系' }).click();
    for (const id of ['P001', 'P002', 'P003']) await first.locator('.group-members input[value="' + id + '"]').check();
    await first.getByRole('button', { name: '先后序贯' }).click();
    await first.getByRole('button', { name: '前移 P003' }).click();
    await first.getByRole('button', { name: '保存关系' }).click();
    await expect(first.locator('[data-group]')).toContainText('P003');
    await saved(page);
    const before = (await download(page, '导出 JSON')).paths[0];
    expect(before.stages[0].plan_uses).toMatchObject([{ plan_id: 'P001', tier: '1A', adjustment: '第一阶段调整' }]);
    expect(before.stages[1].plan_uses).toMatchObject([{ plan_id: 'P001', tier: '2B' }]);
    expect(before.relations).toMatchObject([{ stage_id: before.stages[0].id, type: 'sequential', plan_ids: ['P001', 'P003', 'P002'] }]);
    await page.reload();
    await steps(page, 3);
    expect((await download(page, '导出 JSON')).paths[0]).toEqual(before);
    await first.locator('button.pz-stage-toggle').click();
    await first.locator('[data-use-id="P001"]').click();
    await expect(card.getByLabel('个体化调整')).toHaveValue('第一阶段调整');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  } finally { await f.dispose(); }
});

test('阶段决策由医生手选，待评估项可继续设分支，改选和清除保留关联', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    const stage = page.locator('.pz-stage').first();
    const selectMode = (name: RegExp) => stage.getByRole('radio', { name }).click();
    const exported = async () => (await download(page, '导出 JSON')).paths[0].stages;
    await stage.locator('.pz-stage-toggle').click();
    await expect(stage.locator('.stage-decision :checked')).toHaveCount(0);
    const create = stage.locator('.stage-ref-field').getByRole('button', { name: '＋ 新建并关联方案' });
    await expect(create).toBeVisible();
    await expect(stage.locator('.stage-top-bar [data-create-stage-plan]')).toHaveCount(0);
    await expect(stage).not.toContainText('先建方案卡');
    await selectMode(/方向未定/);
    await expect(create).toHaveCount(0);
    await stage.getByRole('button', { name: '＋ 待评估项' }).click();
    await stage.getByLabel('新待补充事项名称').fill('合成评估项');
    await stage.getByRole('button', { name: '新建并关联待评估项' }).click();
    const [pending, other] = await exported();
    expect(pending).toMatchObject({ decision_mode: '方向未定', plan_ids: [], decisions: [{ missing_id: 'M001', branches: [] }] });
    expect(other.decision_mode).toBeUndefined();
    await selectMode(/方向明确/);
    await expect(create).toHaveCount(0);
    await stage.getByRole('button', { name: '＋ 分支', exact: true }).click();
    await stage.locator('[data-gap-cond-value]').fill('合成结果');
    await stage.getByRole('button', { name: '保存分支' }).click();
    const [conditional] = await exported();
    expect(conditional.decision_mode).toBe('条件分支');
    expect(conditional.decisions[0].branches[0].condition).toBe('合成结果');
    await selectMode(/方案明确/);
    await create.click();
    await expect(create).toBeVisible();
    await page.locator('#card-P001 .rx-name-inp').fill('合成方案');
    await saved(page);
    await page.reload();
    await steps(page, 3);
    await stage.locator('.pz-stage-toggle').click();
    await expect(stage.getByRole('radio', { name: /方案明确/ })).toBeChecked();
    const [direct] = await exported();
    expect(direct).toMatchObject({ decision_mode: '方案明确', plan_ids: ['P001'], decisions: conditional.decisions });
    await stage.getByRole('button', { name: '清除决策情况' }).click();
    const [cleared] = await exported();
    expect(cleared.decision_mode).toBeUndefined();
    expect(cleared.plan_ids).toEqual(['P001']);
    expect(cleared.decisions).toEqual(conditional.decisions);
  } finally { await f.dispose(); }
});

test('推荐等级拒绝已移除的顺位，改选并刷新后只更新本例等级', async ({ page, context }) => {
  const f = await setup(context);
  try {
    await page.goto(url);
    await steps(page, 3);
    await page.locator('.tpl-item').filter({ hasText: 'TCbHP' }).click();
    const card = page.locator('#card-P001');
    const grade = card.getByLabel('推荐等级', { exact: true });
    await card.locator('.patient-fields > summary').click();
    await expect(grade).toHaveValue('');
    await saved(page);
    const { draft, material_hash, revision } = await (await f.api('case91')).json();
    // 无法从推荐顺位推断具体等级，拒绝该记录并保留服务器原值。
    draft.annotations.plans[0].tier = '条件首选';
    const response = await f.api('case91', { case_id: 'case91', material_hash, request_id: randomUUID(), base_revision: revision, draft });
    expect(response.status).toBe(422);
    expect((await (await f.api('case91')).json()).revision).toBe(revision);
    const writes = f.writes();
    async function reopen() {
      await page.reload();
      await steps(page, 3);
      await page.locator('[data-plan-source="P001"] .source-open').click();
      await card.locator('.patient-fields > summary').click();
    }
    await reopen();
    await expect(grade).toHaveValue('');
    await expect(grade.locator('option')).toHaveText(['请选择', '1A', '1B', '2A', '2B', '3']);
    await expect(card.locator('.pz-stage-meta')).not.toContainText('推荐等级');
    const original = (await download(page, '导出 JSON')).plans[0];
    expect(original.tier).toBeUndefined();
    expect(f.writes()).toBe(writes);
    await grade.selectOption('3');
    await saved(page);
    await reopen();
    await expect(grade).toHaveValue('3');
    await expect(grade.locator('option[hidden]')).toHaveCount(0);
    await expect(card.locator('.pz-stage-meta')).toContainText('推荐等级 3');
    expect((await download(page, '导出 JSON')).plans[0]).toEqual({ ...original, tier: '3' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  } finally { await f.dispose(); }
});

test('两处同时标注避免覆盖，可下载冲突副本、放弃载入、再取最新版', async ({ page, context }) => {
  const f = await setup(context);
  const other = await context.newPage();
  try {
    await Promise.all([page.goto(url), other.goto(url)]);
    await expect(text(other)).toHaveValue('测试事实 case91');
    await text(page).fill('第一个窗口');
    await saved(page);
    await text(other).fill('第二个窗口');
    await expect(other.locator('.draft-notice')).toContainText('自动保存已暂停');
    await expect(text(other)).toHaveValue('第二个窗口');
    await other.getByLabel('切换病例').selectOption('case92');
    await expect(other.getByLabel('切换病例')).toHaveValue('case91');
    expect((await download(other, '下载本页草稿')).draft.review.drafts[0][1].text).toBe('第二个窗口');
    expect(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const reload = other.getByRole('button', { name: '载入服务器最新版' });
    other.once('dialog', dialog => dialog.dismiss());
    await reload.click();
    await expect(text(other)).toHaveValue('第二个窗口');
    other.once('dialog', dialog => dialog.accept());
    await reload.click();
    await expect(text(other)).toHaveValue('第一个窗口');
    await expect(other.locator('.draft-notice')).toHaveCount(0);
    expect(f.writes()).toBe(2);
    expect((await (await f.api('case91')).json()).revision).toBe(1);
  } finally { await f.dispose(); }
});

test('读取失败不开放编辑，回执丢失先重放，明确拒绝只允许手动重试', async ({ page, context }) => {
  const f = await setup(context);
  try {
    f.faults.read = true;
    await page.goto(url);
    await expect(page.getByRole('alert')).toContainText('共享草稿读取失败');
    await expect(text(page)).toHaveCount(0);
    f.faults.read = false;
    await page.getByRole('button', { name: '重新加载' }).click();
    f.faults.lost = true;
    await text(page).fill('保存但丢失回执');
    await expect(page.locator('.draft-notice')).toContainText('正在重试');
    await text(page).fill('重试期间继续输入');
    await saved(page);
    const result = await (await f.api('case91')).json();
    expect(result.revision).toBe(2);
    expect(result.draft.review.drafts[0][1].text).toBe('重试期间继续输入');
    expect(f.writes()).toBe(3);
    f.faults.denied = true;
    await text(page).fill('授权失败需重试');
    await expect(page.locator('.draft-notice')).toContainText('403');
    await text(page).fill('保留最新编辑');
    await page.waitForTimeout(1600);
    expect(f.writes()).toBe(4);
    f.faults.denied = false;
    await page.getByRole('button', { name: '重试保存' }).click();
    await saved(page);
    await page.reload();
    await expect(text(page)).toHaveValue('保留最新编辑');
    expect(f.writes()).toBe(5);
  } finally { await f.dispose(); }
});
