import { test, expect, type Page } from '@playwright/test';
import { once } from 'node:events';
import { hostname } from 'node:os';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { intranetFixture } from './draft-fixture.cjs';
import { createIntranet } from '../server/intranet.cjs';

// A non-localhost HTTP origin is important: localhost itself grants secure-only
// browser APIs, which would mask a regression when doctors connect over a LAN.
const host = hostname().toLowerCase();
test.use({
  offline: false,
  launchOptions: {
    chromiumSandbox: true,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP ' + host + ' 127.0.0.1, MAP * ~NOTFOUND'],
  },
});

test('内网 HTTP 打开、共享冲突、重启恢复、切换病例及正式导出', async ({ page, browser }) => {
  const store = intranetFixture();
  let { server } = createIntranet(store);
  const second = await browser.newContext();
  const other = await second.newPage();
  const errors: string[] = [];
  const fact = (p: Page) => p.locator('[data-fact-field="text"]').first();
  const stop = () => new Promise<void>(resolve => server.close(() => resolve()));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    const origin = 'http://' + host + ':' + port + '/';
    for (const p of [page, other]) {
      p.on('pageerror', e => errors.push(e.message));
      await p.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
      await p.goto(origin);
      expect(await p.evaluate(() => [isSecureContext, typeof crypto.subtle, typeof crypto.randomUUID]))
        .toEqual([false, 'undefined', 'undefined']);
      await expect(fact(p)).toHaveValue('测试事实 case91');
      await expect(p.locator('.draft-status')).toContainText('自动保存已开启');
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    await fact(page).fill('重启后保留的内容');
    await expect(page.locator('.draft-status')).toContainText('已保存');
    await fact(other).fill('另一台电脑上未保存的内容');
    await expect(other.locator('.draft-notice')).toContainText('自动保存已暂停');
    await expect(fact(other)).toHaveValue('另一台电脑上未保存的内容');
    other.once('dialog', d => d.accept());
    await other.getByRole('button', { name: '载入服务器最新版' }).click();
    await expect(fact(other)).toHaveValue('重启后保留的内容');
    await page.locator('#stepsTop button').nth(1).click();
    await page.locator('#judgment-J001').fill('合成结论保存测试');
    await page.locator('#stepsTop button').nth(2).click();
    const first = page.locator('[data-phase-id]').first();
    await first.locator('.pz-stage-toggle').click();
    await first.locator('.stage-advanced summary').click();
    await expect(first.locator('[data-extra-decision]')).toHaveCount(0);
    await first.getByLabel('阶段名称').fill('合成治疗阶段');
    await page.locator('.pz-stage-add').click();
    const addedId = await page.locator('[data-phase-id]').last().getAttribute('data-phase-id');
    const added = page.locator('[data-phase-id="' + addedId + '"]');
    await added.getByLabel('阶段名称').fill('合成并行阶段');
    await added.getByLabel('阶段序号').fill('1');
    await added.getByLabel('阶段序号').press('Enter');
    await page.getByRole('button', { name: '+ 添加问题' }).click();
    await page.locator('#care-problem-C001').fill('重启后保留的问题');
    await expect(page.locator('.draft-status')).toContainText('已保存');
    await stop();
    server = createIntranet(store).server;
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    await page.reload();
    await expect(fact(page)).toHaveValue('重启后保留的内容');
    await page.locator('#stepsTop button').nth(1).click();
    await expect(page.locator('#judgment-J001')).toHaveValue('合成结论保存测试');
    await page.locator('#stepsTop button').nth(2).click();
    await expect(first.getByLabel('阶段名称')).toHaveValue('合成治疗阶段');
    await expect(added.getByLabel('阶段名称')).toHaveValue('合成并行阶段');
    await expect(added.getByLabel('阶段序号')).toHaveValue('1');
    await expect(page.locator('.treatment-task')).toHaveCount(0);
    await expect(page.locator('#care-problem-C001')).toHaveValue('重启后保留的问题');
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 JSON', exact: true }).click();
    const file = await pending;
    const exported = JSON.parse(readFileSync(await file.path(), 'utf8'));
    expect(exported.judgments[0].text).toBe('合成结论保存测试');
    expect(exported.existing_issues[0].problem).toBe('重启后保留的问题');
    await file.delete();
    await page.getByLabel('切换病例').selectOption('case92');
    await expect(fact(page)).toHaveValue('测试事实 case92');
    await page.locator('#stepsTop button').nth(2).click();
    await expect(page.locator('.care-item')).toHaveCount(0);
    await page.getByLabel('切换病例').selectOption('case91');
    await expect(fact(page)).toHaveValue('重启后保留的内容');
    await page.locator('#stepsTop button').nth(2).click();
    await expect(page.locator('#care-problem-C001')).toHaveValue('重启后保留的问题');
    expect(errors).toEqual([]);
  } finally {
    await second.close();
    await stop();
    store.cleanup();
  }
});
