import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileSimulation, offlinePage, readReport } from './cases.mjs';

const root = resolve(import.meta.dirname, '..');
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// 两份练习沿用正式病例的预抽事实字段，临床结论和方案由标注者填写。
function practice(id) {
  const input = JSON.parse(readFileSync(join(root, 'examples', id + '.json'), 'utf8'));
  if (input.id !== id || input.simulated !== true || !input.reports.length) throw Error('虚拟病例编号或资料无效');
  const docs = input.reports.map((report, index) => {
    const { date, title, paragraphs } = report;
    if (report.id !== 'SRC-' + String(index + 1).padStart(2, '0')) throw Error(id + ' 来源编号有误');
    const html = [
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + escape(title) + '</title></head>',
      '<body><article style="font:14px/1.72 sans-serif;color:#243857;padding:4px 8px">',
      '<header style="border-bottom:1px solid #e1dcef;padding-bottom:9px">',
      '<div style="color:#66528e;font-size:12px">AI 模拟病例　·　仅供标注练习</div>',
      '<h2 style="font-size:17px;margin:2px 0">' + escape(title) + '</h2>',
      '<time>' + escape(date) + '</time></header>',
      ...paragraphs.map(s => '<p>' + escape(s) + '</p>'),
      '</article></body></html>',
    ].join('\n');
    const bytes = Buffer.from(html);
    return { id: report.id, ...readReport(date + '_' + title + '.html', bytes), bytes };
  });
  const { cancer, scenario, extractedFacts } = input;
  extractedFacts.forEach((fact, i) => {
    const report = input.reports.find(item => item.id === fact.reportId);
    if (fact.id !== 'F' + String(i + 1).padStart(3, '0') || !fact.verbatim ||
        !report?.paragraphs.some(p => p.includes(fact.verbatim))) throw Error(id + ' 预抽事实与原文不一致');
  });
  const reports = docs.map(({ id, title, date, sha256 }) => ({ id, title, date, sha256 }));
  return {
    entry: { id, source: id, count: docs.length, example: false, simulated: true },
    details: { id, reports, cancer, scenario, extractedFacts }, docs,
  };
}

// 只读明确列出的虚拟材料，不扫描 data、草稿目录或其他本地病例。
export function demoCases() {
  return [compileSimulation(root), practice('sim-bc02'), practice('sim-bc03')];
}

async function buildDemo() {
  const library = demoCases();
  const { build } = await import('vite');
  const result = await build({ root, envFile: false, logLevel: 'error', build: { write: false } });
  const files = [result].flat().flatMap(bundle => bundle.output);
  const assets = new Map(files.map(item => [item.fileName, item.type === 'chunk' ? item.code : item.source]));
  const url = (name, mime = 'text/javascript') => {
    if (!assets.has(name)) throw Error('未生成 ' + name);
    return 'data:' + mime + ';base64,' + Buffer.from(assets.get(name)).toString('base64');
  };
  // 练习页携带自己的样式和脚本，移动单个文件即可使用，不改写正式工作台及其静态资源。
  const page = offlinePage(root, library)
    .replace('<base href="../">', '')
    .replace('./assets/workbench.css', () => url('workbench.css', 'text/css'))
    .replace('src="./assets/loader.js" data-app="./assets/workbench.js"', () =>
      'src="' + url('loader.js') + '" data-editors="' + url('editors.js') + '" data-app="' + url('workbench.js') + '"');
  if (page.includes('./assets/') || !page.includes('data-editors="data:')) throw Error('单文件入口资源未完整嵌入');
  const out = join(root, 'output', '虚拟病例标注练习.html');
  mkdirSync(join(root, 'output'), {recursive:true});
  writeFileSync(out, page);
  console.log('虚拟病例练习已生成，双击打开 ' + out);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await buildDemo();
}
