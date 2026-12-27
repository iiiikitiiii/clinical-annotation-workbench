import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import breastPathTemplates from '../path/breast-templates.cjs';
import { attachClinicalDrafts } from './clinical.mjs';

// 只读病例文件夹，不执行材料中的代码。原文件名留在授权后的目录里，URL 只使用编号。
const sourceCode = /^case\d{2,}$/;
const decoder = new TextDecoder('utf-8', { fatal: true });
const byNumber = new Intl.Collator('zh-CN', { numeric: true });

export function readReport(filename, bytes) {
  if (!/^[^/\\]+\.html$/i.test(filename)) throw new Error('病例目录只接受 .html 文件');
  const html = decoder.decode(bytes);
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  if (!/^\s*</.test(markup) || /[\0-\x08\x0b\x0c\x0e-\x1f]/.test(html) ||
      !/<(?:body|div|section|article|main|table|p|h[1-6]|span|img|ul|ol|pre)\b[^>]*>/i.test(markup) ||
      (!markup.replace(/<[^>]*>/g, '').trim() && !/<(?:img|svg)\b/i.test(markup))) {
    throw new Error('病历必须含有可阅读的 HTML 正文');
  }
  const title = filename.slice(0, -5);
  const date = /^(\d{4}-\d{2}-\d{2})(?:[-_ ]|$)/.exec(title)?.[1];
  const valid = date && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
  return { title, date: valid ? date : '', html, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export function compileCases(input, example) {
  const dirs = readdirSync(input, { withFileTypes: true }).sort((a, b) => byNumber.compare(a.name, b.name));
  if (!dirs.length) throw new Error('病例目录为空');
  const library = [];
  for (const dir of dirs) {
    if (!dir.isDirectory() || !sourceCode.test(dir.name)) throw new Error('病例集只允许 case 加数字命名的病例文件夹');
    const source = dir.name;
    const folder = join(input, source);
    const files = readdirSync(folder, { withFileTypes: true });
    if (!files.length) throw new Error(source + ' 没有 HTML 文件');
    const docs = files.map((f, index) => {
      if (!f.isFile()) throw new Error(source + ' 不允许嵌套目录或链接');
      const bytes = readFileSync(join(folder, f.name));
      try {
        return { ...readReport(f.name, bytes), bytes };
      } catch (error) {
        throw new Error(source + ' 的第 ' + (index + 1) + ' 份文件无效。' + error.message);
      }
    });
    const isExample = source === 'case30';
    let seed;
    if (isExample) {
      // 以原始文件名匹配既有 SRC 编号，避免同日文件、无日期文件重排后串联其他证据。
      if (example?.id !== '02-30' || !Array.isArray(example.sources) || example.sources.length !== docs.length) {
        throw new Error('case30 的 HTML 清单与示例标注不一致');
      }
      const { sources, ...prefill } = example;
      if ('reports' in prefill) throw new Error('示例预填数据不得包含病例原文');
      const order = new Map(sources.map(({ title, id }, i) => [title, { id, i }]));
      if (order.size !== docs.length || docs.some(r => !order.has(r.title))) throw new Error('示例有无法匹配的报告');
      docs.sort((a, b) => order.get(a.title).i - order.get(b.title).i);
      for (const [i, r] of docs.entries()) {
        if (order.get(r.title).id !== reportId(i)) throw new Error('示例来源编号有误');
      }
      if (prefill.facts.some(f => f.reportId && !sources.some(s => s.id === f.reportId))) {
        throw new Error('示例事实引用了不存在的报告');
      }
      seed = prefill;
    } else {
      docs.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || byNumber.compare(a.title, b.title));
    }
    const id = isExample ? '02-30' : source;
    const entry = { id, source, count: docs.length, example: isExample };
    const reports = docs.map(({ title, date, sha256 }, index) => ({ id: reportId(index), title, date, sha256 }));
    library.push({ entry, details: { id, reports, seed }, docs });
  }
  return library.sort((a, b) => Number(a.entry.example) - Number(b.entry.example));
}

function reportId(index) {
  return 'SRC-' + String(index + 1).padStart(2, '0');
}

// 模拟材料只读指定的七个源文件，不进入正式病例抽取、模型预填和共享草稿流程。
export function compileSimulation(project) {
  // 模拟病例独立保存在本机。只在明确构建练习入口时加载，单独校验正式材料无需示例文件。
  const { simulationFiles, simulationId, simulationSeed } = createRequire(import.meta.url)('../examples/sim-bc01.mjs');
  const id = simulationId;
  const docs = simulationFiles.map((filename, index) => {
    const bytes = readFileSync(join(project, 'examples', id, filename));
    return { id: reportId(index), ...readReport(filename, bytes), bytes };
  });
  const reports = docs.map(({ id, title, date, sha256 }) => ({ id, title, date, sha256 }));
  return {
    entry: { id, source: id, count: docs.length, example: true, simulated: true },
    details: { id, reports, seed: simulationSeed(docs) }, docs,
  };
}

// 预抽与医生标注分开。即使只替换了同名报告，也必须先重新核对来源和摘录。
export function attachExtractions(library, folder) {
  const cases = new Map(library.filter(item => !item.entry.example).map(item => [item.entry.id, item.details]));
  for (const file of readdirSync(folder, { withFileTypes: true })) {
    const id = /^(case\d{2,})\.json$/.exec(file.name)?.[1];
    const details = cases.get(id);
    if (!file.isFile() || !details) throw new Error('预抽目录只允许当前正式病例的 JSON 文件');
    let input;
    try {
      input = JSON.parse(readFileSync(join(folder, file.name), 'utf8'));
    } catch {
      throw new Error(id + ' 预抽数据无法读取或解析');
    }
    const { reports } = details;
    if (input?.id !== id || !Array.isArray(input.sources) || input.sources.length !== reports.length ||
        reports.some((r, i) => input.sources[i]?.id !== r.id || input.sources[i].sha256 !== r.sha256)) {
      throw new Error(id + ' 预抽来源与当前 HTML 清单不一致，请重新核对');
    }
    if (!Array.isArray(input.facts) || !input.facts.length ||
        Object.keys(input).some(key => !['id', 'cancer', 'scenario', 'sources', 'facts'].includes(key))) {
      throw new Error(id + ' 预抽文件字段或事实列表无效');
    }
    // 仅使用本例明确指定的癌种，不按病史关键词推断，也不改变以后新增病例的默认值。
    if ('cancer' in input && (typeof input.cancer !== 'string' || !input.cancer.trim())) {
      throw new Error(id + ' 预抽癌种无效');
    }
    if ('scenario' in input && (input.cancer !== '乳腺癌' || !breastPathTemplates.some(t => t.scenario === input.scenario))) {
      throw new Error(id + ' 预抽治疗场景没有对应的路径模板');
    }
    const keys = ['id', 'type', 'text', 'status', 'report_usage', 'reportId', 'verbatim'];
    const sourceIds = new Set(reports.map(r => r.id));
    const extractedFacts = input.facts.map((fact, i) => {
      const fid = 'F' + String(i + 1).padStart(3, '0');
      if (fact?.id !== fid || Object.keys(fact).length !== keys.length ||
          !keys.every(key => typeof fact[key] === 'string' && fact[key].trim()) ||
          !sourceIds.has(fact.reportId) || !['confirmed', 'pending_result', 'not_done'].includes(fact.status) ||
          !['explicit', 'analysis_only'].includes(fact.report_usage)) {
        throw new Error(id + ' 的 ' + fid + ' 预抽事实字段或来源无效');
      }
      return fact;
    });
    // 整例通过校验后再写入，避免无效场景或摘录留下部分预填数据。
    if ('cancer' in input) details.cancer = input.cancer;
    if ('scenario' in input) details.scenario = input.scenario;
    details.extractedFacts = extractedFacts;
  }
}

// file:// 不能 fetch 本地文件。按入口需要嵌入 HTML，练习入口只包含虚构资料。
export function offlinePage(project, library) {
  const offline = { catalog: library.map(item => item.entry), cases: {} };
  for (const { entry, details, docs } of library) {
    offline.cases[entry.id] = { ...details, reports: details.reports.map((r, i) => ({ ...r, html: docs[i].html })) };
  }
  const payload = JSON.stringify(offline).replaceAll('<', '\\u003c');
  const template = readFileSync(join(project, '标注工作台.html'), 'utf8');
  return template.replace('<head>', '<head>\n<base href="../">')
    .replace('<!-- offline-data -->', () => '<script type="application/json" id="offline-data">' + payload + '</script>');
}

export function prepareCases(project, { includeSimulation = true } = {}) {
  const data = join(project, 'data');
  const input = join(data, '101-html');
  const seed = readdirSync(input).includes('case30') ?
    JSON.parse(readFileSync(join(data, 'example/02-30.json'), 'utf8')) : undefined;
  const library = compileCases(input, seed);
  if (readdirSync(data).includes('extractions')) attachExtractions(library, join(data, 'extractions'));
  if (readdirSync(data).includes('clinical')) attachClinicalDrafts(library, join(data, 'clinical'));
  const simulation = includeSimulation ? compileSimulation(project) : null;
  if (simulation) library.push(simulation);
  const catalog = library.map(item => item.entry);
  const web = join(data, 'web');
  mkdirSync(join(web, 'metadata'), { recursive: true });
  for (const { entry, details, docs } of library) {
    const folder = join(web, 'cases', entry.source);
    mkdirSync(folder, { recursive: true });
    for (const [index, doc] of docs.entries()) {
      writeFileSync(join(folder, reportId(index) + '.html'), doc.bytes);
    }
    writeFileSync(join(web, 'metadata', entry.source + '.json'), JSON.stringify(details));
  }
  writeFileSync(join(web, 'catalog.json'), JSON.stringify(catalog));
  writeFileSync(join(data, 'offline.html'), offlinePage(project, library));
  if (simulation) writeFileSync(join(data, 'AI标注示例.html'), offlinePage(project, [simulation]));
  console.log('HTML verified:', catalog.length, 'cases,', catalog.reduce((n, item) => n + item.count, 0), 'reports');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  prepareCases(resolve(import.meta.dirname, '..'), { includeSimulation: !process.argv.includes('--without-simulation') });
}
