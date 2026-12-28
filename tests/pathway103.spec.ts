import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';

const demo=resolve('output/虚拟病例标注练习.html');
test.skip(!existsSync(demo),'先运行 npm run demo 生成离线练习页');
test('乳腺癌路径编辑、跨步骤保留和整例导出', async ({page})=>{
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(demo).href);
  await page.getByText('查看方案分支').click();
  const f=page.frameLocator('#pathway103');
  await expect(f.locator('#count9')).toContainText('7/7');
  await f.locator('#editor .priority103 input').check();
  await f.locator('#star11').click();
  await f.locator('#n11').click();
  await f.locator('#body9').fill('练习修改，保留绝经分支条件');
  await f.locator('#path7').click();
  await expect(f.locator('#tree')).toContainText('首选');
  await page.getByText('J006 绝经判断').click();
  await page.getByText('查看方案分支').click();
  await f.locator('#rows7').click();
  await f.locator('#n11').click();
  await expect(f.locator('#body9')).toHaveValue('练习修改，保留绝经分支条件');
  const download=page.waitForEvent('download');
  await page.getByText('导出 JSON',{exact:true}).first().click();
  const data=JSON.parse(readFileSync(await (await download).path(),'utf8'));
  expect(data.treatment_path.version).toBe('10.3');
  expect(data.treatment_path.nodes).toEqual(expect.arrayContaining([
    expect.objectContaining({id:5,p0:true}),
    expect.objectContaining({id:11,priority:'首选',decision_basis:'练习修改，保留绝经分支条件'}),
    expect.objectContaining({id:19,clinical_problem_refs:['J005']})
  ]));
  expect(data.plans.some((p:{text:string})=>p.text==='戈舍瑞林')).toBe(false);
  expect(errors).toEqual([]);
});

test('两份空白练习从阶段开始，添加乳腺癌方案',async({page})=>{
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(pathToFileURL(demo).href);
  for(const id of ['sim-bc02','sim-bc03']){
    await page.getByLabel('切换病例').selectOption(id);
    await expect(page.locator('#case-id')).toHaveText(id);
    await page.getByText('方案标注',{exact:false}).first().click();
    const f=page.frameLocator('#pathway103');
    await f.getByText('＋ 添加治疗',{exact:true}).click();
    await f.locator('#stage9311').click();
    await f.locator('#tree').getByText('＋直接添加方案',{exact:true}).first().click();
    await f.locator('#q').fill('来曲唑');
    await f.locator('#custom').click();
    await expect(f.locator('#tree')).toContainText('来曲唑');
    await expect(f.locator('#count9')).toContainText('0/1');
  }
});

test('内网脚本策略下从同源加载路径编辑器',async({page})=>{
  const html=readFileSync(demo,'utf8')
    .replace(/href="data:text\/css;[^"]+"/, 'href="/assets/workbench.css"')
    .replace(/src="data:[^"]+" data-editors="data:[^"]+" data-app="data:[^"]+"/,
      'src="/assets/loader.js" data-editors="/assets/editors.js" data-app="/assets/workbench.js"');
  const policy="default-src 'none'; script-src 'self'; script-src-attr 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-src 'self'; img-src 'self' data:";
  await page.route('https://workbench.test/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html; charset=utf-8',headers:{'Content-Security-Policy':policy},body:html});
    if(/^\/assets\/(workbench\.css|(editors|loader|workbench|pathway)\.js)$/.test(path))return route.fulfill({path:resolve('.'+path)});
    return route.abort();
  });
  await page.goto('https://workbench.test/');
  await page.getByText('查看方案分支').click();
  const f=page.frameLocator('#pathway103');
  await expect(f.locator('#count9')).toContainText('7/7');
  await f.locator('#path7').click();
  await expect(f.locator('#tree')).toContainText('来曲唑');
});
