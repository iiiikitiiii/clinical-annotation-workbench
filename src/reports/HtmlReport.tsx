import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { Report } from '../types';
import { prepareReport, textRanges, type ReportHit } from './documents';

interface Props {
  report: Report;
  index: number;
  total: number;
  dialog?: boolean;
  active: boolean;
  quote?: string;
  query: string;
  hit?: ReportHit;
  locate?: number;
}

function reveal(article: HTMLElement, target: number) {
  const pane = article.parentElement!;
  pane.scrollTop += target - pane.getBoundingClientRect().top - Math.min(110, pane.clientHeight * 0.27);
}

// 每份原文独立排版，父页面只读取尺寸、搜索结果和医生主动选中的文字。
export const HtmlReport = memo(function HtmlReport({ report, index, total, dialog, active, quote, query, hit, locate }: Props) {
  const container = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [seen, setSeen] = useState(index === 0 || !!dialog);
  const [doc, setDoc] = useState<Document | null>(null);
  const show = seen || active || Boolean(hit);

  useLayoutEffect(() => {
    if (seen) return;
    if (show) { setSeen(true); return; }
    // 长病例可能有几十份文档。接近视口才创建 iframe，搜索仍遍历完整病例。
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setSeen(true);
    }, { root: container.current!.parentElement, rootMargin: '600px 0px' });
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, [seen, show]);

  useLayoutEffect(() => {
    if (!doc || !frame.current) return;
    const element = frame.current;
    const body = doc.body;
    const sheet = doc.documentElement;
    let width = 0;
    function fit() {
      if (!element.clientWidth || !body) return;
      // 只有原始版式超出阅读栏时才放宽表格和横排图片的换行限制。
      if (width !== element.clientWidth) {
        width = element.clientWidth;
        body.classList.remove('wb-fit', 'wb-tight');
      }
      if (sheet.scrollWidth > width + 1) body.classList.add('wb-fit');
      if (sheet.scrollWidth > width + 1) body.classList.add('wb-tight');
      const height = Math.ceil(Math.max(body.getBoundingClientRect().height, body.scrollHeight));
      if (height <= 0) return;
      if (element.height !== String(height + 2)) element.height = String(height + 2);
      // 部分原始病历有绝对定位页脚，正文高度不含这部分。
      const extra = sheet.scrollHeight - element.clientHeight;
      if (extra > 1) element.height = String(height + 2 + extra);
    }
    const observer = new ResizeObserver(fit);
    observer.observe(body);
    fit();
    return () => observer.disconnect();
  }, [doc]);

  useLayoutEffect(() => {
    const article = container.current;
    const page = frame.current;
    if (!doc || !page || !article || !doc.defaultView) return;
    const win = doc.defaultView;
    const marks = win.CSS.highlights;
    const found = textRanges(doc.body, query);
    const cited = quote && textRanges(doc.body, quote).values().next().value;
    if (found.size) marks.set('finds', new win.Highlight(...found.values()));
    if (cited) marks.set('quote', new win.Highlight(cited));
    const current = hit && !hit.title ? found.get(hit.offset) : undefined;
    if (current) {
      const mark = new win.Highlight(current);
      mark.priority = 2;
      marks.set('current', mark);
    }
    const tick = requestAnimationFrame(() => {
      const target = hit ? current : cited;
      if (target) {
        const rect = target.getClientRects()[0];
        if (rect) reveal(article, page.getBoundingClientRect().top + rect.top);
      } else if (hit || quote) reveal(article, article.getBoundingClientRect().top);
    });
    return () => {
      cancelAnimationFrame(tick);
      for (const key of ['finds', 'quote', 'current']) marks.delete(key);
    };
  }, [doc, query, hit, quote, locate]);

  const titleId = dialog ? 'report-title-' + report.id : undefined;
  return <article ref={container} className={'report-paper html-paper' + (!dialog && active ? ' selected-source' : '')}
    id={dialog ? 'report-' + report.id : undefined} aria-labelledby={titleId}
    data-add-report={!dialog ? report.id : undefined}
    data-position={!dialog ? '第 ' + (index + 1) + ' / ' + total + ' 份 · ' + report.id : undefined}>
    <h3 tabIndex={dialog ? -1 : undefined} id={titleId}>
      {hit?.title ? <mark>{report.title}</mark> : report.title}
    </h3>
    {show ? <iframe ref={frame} title={report.label} sandbox="allow-same-origin" referrerPolicy="no-referrer"
      srcDoc={prepareReport(report).source} onLoad={e => setDoc(e.currentTarget.contentDocument)} />
      : <div className="report-placeholder" aria-hidden="true" />}
  </article>;
});
