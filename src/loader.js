import { sha256 as digest } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

// 先验证本例全部 HTML，再启动原生编辑器和 React；任一文件错误都不挂载半份病例。
(() => {
  const app = document.currentScript.dataset.app;
  const status = document.querySelector('#root [role="status"]');
  const query = new URLSearchParams(location.search);
  const embedded = document.getElementById('offline-data');
  // 单文件练习页内嵌编辑器。正式站点始终从本地静态资源加载。
  const editorScript = embedded && document.currentScript.dataset.editors
    ? document.currentScript.dataset.editors : './assets/editors.js';
  if (location.protocol === 'file:' && !embedded) {
    location.replace(new URL('./data/offline.html' + location.search + location.hash, location.href));
    return;
  }

  function requireValue(value, message) {
    if (!value) throw new Error(message);
  }
  async function get(path, mime) {
    const response = await fetch(path, { credentials: 'same-origin', redirect: 'error', cache: 'no-store' });
    requireValue(response.ok, '读取病例失败（HTTP ' + response.status + '）');
    requireValue(response.headers.get('Content-Type')?.split(';')[0].trim() === mime, '服务器返回的文件格式错误');
    return response;
  }
  async function json(path) {
    return (await get(path, 'application/json')).json();
  }
  // 普通内网 HTTP 没有 SubtleCrypto。各入口对原始字节做同一 SHA-256 校验。
  function sha256(bytes) {
    return bytesToHex(digest(new Uint8Array(bytes)));
  }
  // 只有明确的第 0 版表示本例还没有草稿。读取失败时禁止用预填值覆盖已有标注。
  async function loadDraft(id, hash) {
    status.textContent = '正在读取 ' + id + ' 的共享草稿…';
    let response;
    try {
      response = await fetch('./api/annotation-drafts/' + id, {
        headers: { 'X-Annotation-Draft': '1' }, cache: 'no-store', credentials: 'same-origin',
        redirect: 'error', signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw new Error('未能连接草稿服务，请检查网络后重试。');
    }
    requireValue(response.status !== 409, '病例资料版本已变化，请联系管理员核对已有草稿。');
    requireValue(response.status === 200, '共享草稿读取失败（HTTP ' + response.status + '），请重试。');
    let saved;
    try { saved = await response.json(); } catch { throw new Error('服务器返回的草稿格式错误。'); }
    requireValue(saved?.case_id === id && saved.material_hash === hash, '共享草稿与本次加载的病例资料不一致，请刷新重试。');
    requireValue(Number.isSafeInteger(saved.revision) && (saved.revision === 0 ?
      saved.draft === null && saved.updated_at === null :
      saved.revision > 0 && saved.draft?.version === 5 && Number.isFinite(Date.parse(saved.updated_at))),
    '共享草稿内容或版本异常，已停止加载。');
    if (saved.draft) {
      try { window.annotationEditor.restoreDraft(saved.draft); }
      catch { throw new Error('共享草稿恢复失败，已保留服务器原记录，请联系管理员核对。'); }
    }
    window.workbenchCase.online = { materialHash: hash, revision: saved.revision, updatedAt: saved.updated_at };
  }
  function loadScript(path, module) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      if (module) script.type = 'module';
      script.src = path;
      script.onload = resolve;
      script.onerror = () => reject(new Error('加载工作台脚本失败'));
      document.body.append(script);
    });
  }
  function newCase({ reports, extractedFacts = [], cancer = '', scenario = '' }) {
    requireValue(Array.isArray(extractedFacts), '预抽事实格式无效');
    const sources = new Map(reports.map(r => [r.id, r]));
    const texts = new Map();
    const compact = text => text.replace(/\s+/gu, '');
    const facts = extractedFacts.map(({ id, type, text, status, report_usage, reportId, verbatim }, i) => {
      const report = sources.get(reportId);
      requireValue(report && id === 'F' + String(i + 1).padStart(3, '0') && type && text && verbatim,
        '预抽事实或来源编号无效');
      // 在惰性模板中核对跨单元格的摘录。只解析被引用的报告，每份最多一次。
      if (!texts.has(reportId)) {
        const template = document.createElement('template');
        template.innerHTML = report.html;
        const tree = template.content;
        tree.querySelectorAll('title,script,style,template,noscript,iframe,object,svg').forEach(el => el.remove());
        texts.set(reportId, compact(tree.textContent));
      }
      const quote = compact(verbatim);
      requireValue(quote && texts.get(reportId).includes(quote), id + ' 的摘录与 ' + reportId + ' 原文不一致');
      return { id, reportId, type, text, status, action: 'pending', verbatim, src: report.title, reportSection: 0, report_usage };
    });
    return {
      visitDate: '', machineReport: '', facts,
      annotations: {
        cancer, scenario, judgments: [], missingInformation: [], existingIssues: [], plans: [],
        negativeRubrics: [], checklist: [], paths: [],
        pathway: { scenario: '', status: '', gates: [], network: { seq: 0, entry: '', safety: [], nodes: [] },
          stageLinks: [], stages: [] },
      },
    };
  }
  async function load() {
    const local = embedded && JSON.parse(embedded.textContent);
    embedded?.remove();
    const catalog = local ? local.catalog : await json('./catalog.json');
    requireValue(Array.isArray(catalog) && catalog.length && catalog.every(item => {
      if (!Number.isInteger(item.count) || item.count < 1) return false;
      // 两份仅预抽的练习只在离线页开放，不能用模拟标志绕开正式病例的共享草稿。
      if (item.simulated !== undefined) {
        if (item.simulated !== true || item.id !== item.source) return false;
        if (item.id === 'sim-bc01') return item.example === true;
        return !!local && item.example === false && ['sim-bc02', 'sim-bc03'].includes(item.id);
      }
      return /^case\d{2,}$/.test(item.source) && item.id === (item.example ? '02-30' : item.source) &&
        (item.source === 'case30') === item.example;
    }), '病例目录无效');
    const requested = query.get('case');
    const current = requested === null ? catalog[0] : catalog.find(item => item.id === requested || item.source === requested);
    requireValue(current, '没有找到指定病例，请核对病例编号');
    const { id, source, count, example, simulated } = current;
    const metadata = local ? null : await (await get('./metadata/' + source + '.json', 'application/json')).arrayBuffer();
    const details = local ? local.cases[id] : JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(metadata));
    requireValue(details?.id === id && details.reports?.length === count, '病例和报告清单不一致');
    requireValue(example ? details.seed?.id === id && !details.extractedFacts : !details.seed, '预填标注与病例不一致');
    let cursor = 0;
    let completed = 0;
    const progress = () => { status.textContent = '正在打开 ' + id + ' · ' + completed + ' / ' + count + ' 份 HTML 报告'; };
    progress();
    // 限制并发连接数。文件按清单位置写回，不能按请求完成顺序排列。
    async function readNext() {
      while (cursor < count) {
        const index = cursor++;
        const report = details.reports[index];
        requireValue(report.id === 'SRC-' + String(index + 1).padStart(2, '0') && typeof report.title === 'string',
          '报告编号或标题无效');
        if (!local) {
          const path = './cases/' + source + '/' + report.id + '.html';
          const bytes = await (await get(path, 'text/html')).arrayBuffer();
          const hash = sha256(bytes);
          requireValue(hash === report.sha256, report.id + ' 内容与病例清单不一致，请刷新重试');
          report.html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        }
        requireValue(typeof report.html === 'string' && report.html.trim(), report.id + ' 缺少 HTML 正文');
        report.label = report.id + ' · ' + report.title;
        completed++;
        progress();
      }
    }
    await Promise.all(Array.from({ length: Math.min(count, 5) }, readNext));
    window.workbenchCase = {
      ...(example ? details.seed : newCase(details)), id, source, example, simulated, catalog, reports: details.reports,
      clinicalDraft: details.clinicalDraft,
    };
    await loadScript(editorScript, false);
    requireValue(window.annotationEditor, '病例编辑器初始化失败');
    if (!example && details.cancer !== undefined) {
      requireValue(window.annotationEditor.CANCERS.includes(details.cancer), '病例预填癌种不在可选范围内');
    }
    if (details.clinicalDraft !== undefined) {
      const { clinicalCodes, state, facts } = window.annotationEditor;
      const { cancer, ...draft } = details.clinicalDraft ?? {};
      requireValue(cancer === state.cancer && clinicalCodes?.validDraft?.(draft, cancer, facts),
        '分期分型预填与当前病例或选项不匹配，请核对病例数据版本');
    }
    if (!example && details.scenario !== undefined) {
      requireValue(window.annotationEditor.state.paths.length === 1, '预填治疗场景没有对应的路径模板');
    }
    if (simulated) document.title = 'AI 模拟病例 · 乳腺癌标注练习';
    if (!local && !simulated) await loadDraft(id, sha256(metadata));
    await loadScript(app, app.endsWith('.tsx'));
  }
  load().catch(error => {
    const root = document.getElementById('root');
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = '无法打开病例。' + (error instanceof SyntaxError ? '病例清单解析失败。' : error.message);
    const link = document.createElement('a');
    link.textContent = '打开首例';
    link.href = location.pathname;
    const retry = document.createElement('button');
    retry.className = 'ui-btn';
    retry.textContent = '重新加载';
    retry.onclick = () => location.reload();
    root.replaceChildren(message, retry, link);
  });
})();
