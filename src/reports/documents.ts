import type { Report } from '../types';

export interface ReportHit {
  id: string;
  offset: number;
  length: number;
  title: boolean;
}

const prepared = new WeakMap<Report, { source: string; text: string }>();
const policy = "default-src 'none'; script-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'";
const style = [
  'html,body{width:100%!important;min-width:0!important;margin:0!important;box-sizing:border-box!important;height:auto!important;min-height:0!important}',
  'body{display:flow-root!important;overflow-wrap:anywhere;overflow:visible!important}',
  'img,svg{max-width:100%!important} img{height:auto!important;min-width:0!important;object-fit:contain} a,button{pointer-events:none}',
  '.print-btn{display:none!important}',
  // 以病历本身的高度撑开阅读栏。100vh 在自动调高的 iframe 内会反复拉长页面。
  'body :is(.container,.app-container,.mobile-container){min-height:0!important}',
  'body :has(>.watermark){overflow:clip!important}',
  'body.wb-fit :is(div,main,section,header,footer,p){flex-wrap:wrap!important;min-width:0!important;max-width:100%!important;box-sizing:border-box!important}',
  'body.wb-fit :is(table,td,th,span){min-width:0!important;white-space:normal!important;overflow-wrap:anywhere!important;word-break:break-word!important}',
  'body.wb-fit table{width:100%!important;max-width:100%!important}',
  'body.wb-tight table{table-layout:fixed!important}body.wb-tight :is(th,td){width:auto!important;box-sizing:border-box!important}',
  '::highlight(finds){background:#ffe989;color:#322b11}::highlight(current){background:#ffaa48;color:#321b03}',
  '::highlight(quote){background:#ffe184;color:#352511;text-decoration:underline #c28215}',
  '@media(max-width:900px){body{padding:0!important;background:white!important}',
  'body>div,body>main,body>section,.page,.container,.report-container{box-sizing:border-box!important;min-width:0!important;max-width:100%!important;margin-inline:auto!important;box-shadow:none!important}',
  'body>div:only-of-type,body>main,.page,.report-container{padding-inline:clamp(6px,2vw,18px)!important;min-height:0!important}',
  'table{max-width:100%!important;min-width:0!important} td,th{overflow-wrap:anywhere;white-space:normal!important}}',
  '@media(max-width:540px){td,th{padding-inline:3px!important}body{font-size:14px}h1{font-size:20px}}',
].join('\n');

// 原始字节留在病例目录；仅在不执行脚本的 template 中整理阅读副本。
// 脚本、链接和外部资源不参与展示，样式只在独立的沙箱文档中生效。
export function prepareReport(report: Report) {
  const cached = prepared.get(report);
  if (cached) return cached;
  const template = document.createElement('template');
  template.innerHTML = report.html;
  const tree = template.content;
  tree.querySelectorAll('title,meta,base,link,script,iframe,frame,object,embed,portal,template,noscript,foreignObject,animate,set,animateMotion,animateTransform').forEach(el => el.remove());
  const sheets = [...tree.querySelectorAll('style')].map(el => {
    el.remove();
    // 避免新报告用视口高度定义容器，使文档高度和父页面的自动调高相互依赖。
    el.textContent = (el.textContent || '').replace(/\b(?:min-|max-)?height\s*:[^;{}]*\d(?:[dls]?vh)\b[^;{}]*/gi, '');
    return el.outerHTML;
  });
  for (const el of tree.querySelectorAll('*')) {
    if (el instanceof HTMLElement || el.hasAttribute('style')) {
      const inline = (el as HTMLElement).style;
      for (const prop of ['height', 'min-height', 'max-height']) {
        if (/\d[dls]?vh\b/i.test(inline?.getPropertyValue(prop))) inline.removeProperty(prop);
      }
    }
    for (const { name, value } of [...el.attributes]) {
      if (/^(?:on|.*href$|srcdoc$|srcset$|action$|formaction$|autofocus$|contenteditable$|ping$|target$|poster$|background$|download$)/i.test(name) ||
          (name === 'src' && !(el.localName === 'img' && /^data:image\/(?:jpe?g|png|gif|webp|avif|bmp);base64,/i.test(value)))) {
        el.removeAttribute(name);
      }
    }
    if (el.matches('input,button,textarea,select')) el.setAttribute('disabled', '');
  }
  const source = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
    sheets.join('') + '<style>' + style + '</style></head><body>' + template.innerHTML + '</body></html>';
  const doc = { source, text: normalize(tree.textContent || '') };
  prepared.set(report, doc);
  return doc;
}

function normalize(value: string) {
  return value.replace(/\s+/gu, '').toLowerCase();
}

export function reportHits(reports: Report[], query: string) {
  const needle = normalize(query);
  const hits: ReportHit[] = [];
  if (needle) for (const report of reports) {
    for (const title of [true, false]) {
      const body = title ? normalize(report.title) : prepareReport(report).text;
      for (let i = body.indexOf(needle); i !== -1; i = body.indexOf(needle, i + needle.length)) {
        hits.push({ id: report.id, offset: i, length: needle.length, title });
      }
    }
  }
  return hits;
}

// 表格单元格和内联标签会把一次命中拆成多个文本节点。按非空白字符回映到 DOM，
// 不替换原内容，也不丢失跨单元格选取的文本。
export function textRanges(root: HTMLElement, query: string) {
  const needle = normalize(query);
  const ranges = new Map<number, Range>();
  if (!needle) return ranges;
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Node[] = [];
  const offsets: number[] = [];
  let body = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const original = node.textContent || '';
    for (const match of original.matchAll(/\S/g)) {
      const char = match[0].toLowerCase();
      body += char;
      for (let i = 0; i < char.length; i++) {
        nodes.push(node);
        offsets.push(match.index);
      }
    }
  }
  for (let start = body.indexOf(needle); start !== -1; start = body.indexOf(needle, start + needle.length)) {
    const end = start + needle.length - 1;
    const range = doc.createRange();
    range.setStart(nodes[start], offsets[start]);
    range.setEnd(nodes[end], offsets[end] + 1);
    ranges.set(start, range);
  }
  return ranges;
}
