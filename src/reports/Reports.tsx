import { useLayoutEffect, useRef, useState } from 'react';
import { data, facts, review } from '../engine';
import { updateDraft } from '../facts/review';
import { toast, useUI } from '../store';
import { HtmlReport } from './HtmlReport';
import { useHtmlSearch } from './ReportSearch';

const { reports } = data;

export function openReports(id?: string) {
  const { page, factId } = useUI.getState();
  const current = page === 1 && facts.find(f => f.id === factId);
  const target = id || (current && current.reportId) || (page === 1 && review.reportId) || reports[0]?.id;
  if (target) useUI.setState({ rawReport: target });
  else toast('本例没有原始报告');
}

export function ReportsDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useUI(s => s.rawReport);
  const search = useHtmlSearch(true);
  const index = reports.findIndex(report => report.id === id);
  const report = reports[index];
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!id || !dialog) return;
    const opening = !dialog.open;
    if (opening) dialog.showModal();
    const pane = document.getElementById('rawReportPane')!;
    pane.scrollTop = 0;
    dialog.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (opening) pane.querySelector<HTMLElement>('article:not([hidden]) h3')?.focus({ preventScroll: true });
  }, [id]);

  return <dialog ref={ref} id="rawReports" className="report-dialog" aria-labelledby="reportDialogTitle"
    onClose={() => { search.clear(); useUI.setState({ rawReport: null }); }}>
    <header className="report-header"><div><h2 id="reportDialogTitle">原始报告</h2>
      <p id="case-report-count">病例 {data.id} · {reports.length} 份 HTML 报告</p></div>
      <form method="dialog"><button className="ui-btn" value="close" aria-label="关闭原始报告">关闭</button></form>
    </header>
    {id && search.control}
    <div className="report-layout">
      <nav className="report-list" aria-label="报告目录">
        {reports.map(r => <button key={r.id} data-report-id={r.id} aria-current={r.id === id ? 'true' : undefined}
          onClick={() => useUI.setState({ rawReport: r.id })}><b>{r.label}</b><span>{r.date}</span></button>)}
      </nav>
      <div id="rawReportPane" className="report-pane">
        {report && <HtmlReport key={id} index={index} report={report} total={reports.length} dialog active
          query={search.query} hit={search.hit?.id === report.id ? search.hit : undefined} />}
      </div>
    </div>
  </dialog>;
}

function readQuote() {
  // 不同 iframe 可同时保留选区，优先读当前取得焦点的原文。
  const frames = [...document.querySelectorAll<HTMLIFrameElement>('#evidenceBody iframe')];
  frames.sort((a, b) => Number(b === document.activeElement) - Number(a === document.activeElement));
  for (const frame of frames) {
    const id = frame.closest<HTMLElement>('[data-add-report]')?.dataset.addReport;
    const selection = frame.contentDocument?.getSelection();
    if (!id || !selection?.rangeCount || selection.isCollapsed) continue;
    const text = selection.toString().trim();
    if (text) return { id, text, section: 0 };
  }
  return null;
}

function scrollWithin(pane: HTMLElement, id: string) {
  const page = [...pane.children].find(item => (item as HTMLElement).dataset.addReport === id);
  if (page) pane.scrollTop += page.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8;
}

function QuoteTools({ onJump }: { onJump: (id: string) => void }) {
  const remembered = useRef<ReturnType<typeof readQuote>>(null);
  function setSource(id: string, section: number | null) {
    review.reportId = id;
    review.section = section;
    useUI.getState().refreshFacts();
  }
  function copyQuote() {
    const quote = readQuote() ?? remembered.current;
    remembered.current = null;
    const fact = facts.find(f => f.id === review.newId);
    if (!fact || !quote?.text) return toast('请先在一份报告内选中要引用的原文');
    const text = (review.drafts.get(fact.id)?.verbatim ?? fact.verbatim).trim();
    if (text && review.reportId && review.reportId !== quote.id) return toast('摘录中已有另一份报告的内容，请先清空再引用');
    if (text !== quote.text) updateDraft(review, fact, 'verbatim', [text, quote.text].filter(Boolean).join('\n'));
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('#evidenceBody iframe')) {
      frame.contentDocument?.getSelection()?.removeAllRanges();
    }
    setSource(quote.id, quote.section);
    document.querySelector<HTMLTextAreaElement>('#card-' + fact.id + ' .fact-quote')?.focus({ preventScroll: true });
  }
  return <div id="addReportTools" className="add-report-tools">
    <label htmlFor="addReportSelect">报告目录（可向下连续阅读）</label>
    <select id="addReportSelect" className="sel" value={review.reportId}
      onChange={e => { remembered.current = null; setSource(e.target.value, null); onJump(e.target.value); }}>
      <option value="">选择来源并跳转到该报告</option>
      {reports.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
    </select>
    <div className="source-clip"><button id="quoteReportSelection" className="mini-btn"
      onPointerDown={e => { remembered.current = readQuote(); if (remembered.current) e.preventDefault(); }}
      onClick={copyQuote}>引用选中的原文</button>
      <span id="addReportSource">{review.reportId ? '来源：' + review.reportId : '来源未选'}</span>
    </div>
  </div>;
}

export function EvidencePanel() {
  const pane = useRef<HTMLDivElement>(null);
  const search = useHtmlSearch(false);
  const reviewPage = useUI(s => s.page === 1);
  const collapsed = useUI(s => s.sidebarCollapsed);
  const enabled = useUI(s => s.evidenceEnabled);
  const factId = useUI(s => s.factId);
  const targetId = useUI(s => s.evidenceId);
  const requested = useUI(s => s.reportJump);
  const version = useUI(s => s.locateVersion);
  useUI(s => s.factVersion);
  const [jump, setJump] = useState<{ fact: string; report: string }>();
  const visible = reviewPage && !collapsed;
  const active = visible && enabled;
  const adding = factId === review.newId;
  const target = facts.find(f => f.id === targetId);
  const source = adding ? review.reportId : target?.reportId ?? (jump?.fact === factId ? jump.report : '');
  const quote = target?.verbatim?.trim();

  useLayoutEffect(() => {
    if (requested) jumpTo(requested.id);
  }, [requested]);

  useLayoutEffect(() => {
    if (!active || !targetId || !pane.current) return;
    if (source && !adding) scrollWithin(pane.current, source);
    if (matchMedia('(max-width:850px)').matches && !adding) {
      document.getElementById('evidencePanel')?.scrollIntoView({ block: 'start' });
    }
  }, [version, active, source, targetId, adding]);

  function jumpTo(id: string) {
    if (!pane.current || !id) return;
    useUI.setState({ evidenceId: '' });
    search.clear();
    setJump({ fact: factId, report: id });
    scrollWithin(pane.current, id);
  }
  function enlarge() {
    const body = pane.current!;
    const line = body.getBoundingClientRect().top + body.clientHeight / 3;
    const page = [...body.children].find(el => el.getBoundingClientRect().bottom > line) as HTMLElement | undefined;
    openReports(page?.dataset.addReport);
  }
  function returnToFact() {
    const card = document.getElementById('card-' + factId);
    card?.scrollIntoView({ block: 'center' });
    card?.querySelector<HTMLElement>('.report-jump')?.focus({ preventScroll: true });
  }
  const note = adding ? '补录事实 · 可从下方原文选取摘录'
    : target ? (target.reportId ? targetId + ' · ' + target.reportId : '该事实未关联报告')
    : '连续阅读 · 共 ' + reports.length + ' 份';
  return <section id="evidencePanel" className="panel evidence-panel" hidden={!visible} aria-labelledby="evidenceTitle">
    <header className="evidence-head">
      <div><h3 id="evidenceTitle">病例原文</h3><p id="evidenceNote" role="status" hidden={!active}>{note}</p></div>
      <div className="evidence-actions">
        {factId && <button className="mini-btn evidence-back" onClick={returnToFact}>返回事实</button>}
        <button className="mini-btn" aria-haspopup="dialog" onClick={enlarge}>放大查看</button>
        <button className="mini-btn" id="evidenceToggle" aria-controls="evidenceBody" aria-expanded={active}
          onClick={() => useUI.setState({ evidenceEnabled: !enabled })}>{active ? '收起原文' : '展开原文'}</button>
      </div>
    </header>
    <label id="reportJumpTools" className="report-jump-tools" hidden={!active || adding}>跳转报告
      <select id="reportJumpSelect" className="sel" aria-controls="evidenceBody" value="" onChange={e => jumpTo(e.target.value)}>
        <option value="">按编号或名称选择报告</option>
        {reports.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
    </label>
    {active && adding && <QuoteTools onJump={jumpTo} />}
    {search.control}
    <div className="evidence-body" id="evidenceBody" tabIndex={0} ref={pane} hidden={!active} aria-label="病例原文，连续阅读全部报告">
      {reports.map((r, i) => <HtmlReport key={r.id} report={r} index={i} total={reports.length}
        active={source === r.id} quote={target?.reportId === r.id ? quote : undefined}
        locate={target?.reportId === r.id ? version : undefined} query={search.query}
        hit={search.hit?.id === r.id ? search.hit : undefined} />)}
    </div>
  </section>;
}
