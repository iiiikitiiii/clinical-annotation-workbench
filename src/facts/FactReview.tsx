import { flushSync } from 'react-dom';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { data, facts, review } from '../engine';
import { toast, useUI } from '../store';
import type { Fact, FactField } from '../types';
import {
  actionLabels, commitRows, createFact, pageFor, pageTarget, resetNew, standardTypes,
  statusLabels, toggleDeletion, updateDraft,
} from './review';

const { beforeDeletion } = review;
const rowClasses = { pending: '', confirmed: 'conf', corrected: 'corr', rejected: 'rej' };

function FactStats() {
  const pre = facts.filter(f => f.src !== '标注员补充');
  const added = facts.filter(f => f.src === '标注员补充' && f.action === 'confirmed').length;
  const confirmed = pre.filter(f => f.action === 'confirmed').length;
  const pending = facts.filter(f => f.action === 'pending').length;
  if (!pre.length) return <div className="unified-callout">
    <span className="unified-callout-tag">手动标注</span>
    <div>本例有 <b>{data.reports.length} 份 HTML 报告</b>，暂无预抽事实。点击「添加事实」后，在病历中选中文字并引用，即可关联来源。</div>
  </div>;
  const stats = [
    ['预抽总数', pre.length, ''],
    ['确认', confirmed, 'var(--ok)'],
    ['修正', pre.filter(f => f.action === 'corrected').length, 'var(--warn)'],
    ['删除', pre.filter(f => f.action === 'rejected').length, 'var(--danger)'],
    ['补充(漏抽)', added, 'var(--purple)'],
    ['预抽条目确认占比', pre.length ? (100 * confirmed / pre.length).toFixed(0) + '%' : '—', 'var(--brand)'],
  ] as const;
  return <>
    <div className="unified-callout"><span className="unified-callout-tag">校验目标</span>
      <div>已从病历中预抽 <b>{pre.length}</b> 条事实。点击单元格直接修改。核对后点「确认并下一页」保存本页修改并翻页，最后一页点「确认本页」。</div>
    </div>
    <details className="ui-fold"><summary>事实校验统计 · 按当前标注进度汇总</summary>
      <div className="card"><div className="hd"><span className="cid">事实校验统计</span><span className="ttl">按当前标注进度汇总</span></div>
        <div className="bd"><div className="revstat">
          {stats.map(([name, value, color]) => <div key={name}><b style={{ color }}>{value}</b><span>{name}</span></div>)}
        </div>
        <div className="hint">确认表示抽取正确，修正表示内容有误，删除表示不应抽取，补充表示模型漏抽。确认占比为已确认数除以预抽总数。</div>
        {pending > 0 && <div className="check-item ci-warn" style={{ marginTop: 8 }}><b>还有 {pending} 条待校验</b>建议校验完成后再进入临床结论标注。</div>}
        </div>
      </div>
    </details>
  </>;
}

function focusRow(id: string, field?: string) {
  const row = document.getElementById('card-' + id);
  const cell = field && row?.querySelector<HTMLElement>('[data-fact-field="' + field + '"]');
  (cell || row)?.focus({ preventScroll: true });
}

function refreshRow(id: string) {
  const field = (document.activeElement as HTMLElement | null)?.dataset.factField;
  flushSync(() => {
    useUI.getState().focusFact(id);
    useUI.getState().refreshFacts();
  });
  focusRow(id, field);
}

function save(rows: Fact[], confirm: boolean) {
  const invalid = commitRows(rows, review, data.reports, confirm);
  if (invalid) {
    toast('请填写规范陈述');
    focusRow(invalid, 'text');
    return false;
  }
  return true;
}

function addFact() {
  const first = !facts.length;
  const id = createFact(facts, review);
  if (first) review.reportId = useUI.getState().reportJump?.id ?? '';
  flushSync(() => {
    useUI.getState().focusFact(id, true);
    useUI.getState().refreshFacts();
  });
  focusRow(id, 'text');
}

function cancel(fact: Fact) {
  review.drafts.delete(fact.id);
  if (review.newId !== fact.id) return refreshRow(fact.id);
  const index = facts.indexOf(fact);
  facts.splice(index, 1);
  resetNew(review);
  if (useUI.getState().selected.includes(fact.id)) useUI.getState().toggleFact(fact.id);
  refreshRow(facts[Math.min(index, facts.length - 1)]?.id ?? '');
}

// 鼠标和触屏轻点都在 mousedown 后转移焦点。按下至松开之间保持原行高，
// 让来源链接和后续行留在原位。键盘切换焦点无需等待鼠标事件。
function holdQuoteDuringClick() {
  let held: HTMLTextAreaElement | undefined;
  function release() {
    if (held) delete held.dataset.holdOpen;
    held = undefined;
  }
  function hold(event: MouseEvent) {
    const field = document.activeElement;
    if (field instanceof HTMLTextAreaElement && field.matches('.fact-quote') && event.target !== field) {
      held = field;
      field.dataset.holdOpen = '';
    }
  }
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  document.addEventListener('mousedown', hold, options);
  document.addEventListener('mouseup', release, options);
  document.addEventListener('pointercancel', release, options);
  window.addEventListener('blur', release, { signal: controller.signal });
  return () => { controller.abort(); release(); };
}

function FactRow({ fact, active, types }: { fact: Fact; active: boolean; types: string[] }) {
  const id = fact.id;
  const current = { ...fact, ...review.drafts.get(id) };
  const added = id === review.newId;
  const dirty = added || review.drafts.has(id);
  const deleted = fact.action === 'rejected';
  const source = added ? data.reports.find(r => r.id === review.reportId) : null;
  // 补录报告的 label 自带编号，预抽事实的标题通常只有名称。来源栏只显示一次编号。
  const title = fact.reportTitle || fact.src;
  const prefix = fact.reportId + ' · ';
  const sourceLabel = added ? (source?.label ?? '选择来源报告')
    : title.startsWith(prefix) ? title : prefix + title;

  function edit<K extends FactField>(field: K, value: Fact[K]) {
    updateDraft(review, fact, field, value);
    useUI.getState().refreshFacts();
  }

  function saveOne() {
    if (!save([fact], false)) return;
    refreshRow(id);
    toast('本行已保存');
  }

  function keyboard(event: KeyboardEvent<HTMLTableRowElement>) {
    if (event.nativeEvent.isComposing || !dirty || !(event.target as HTMLElement).matches('[data-fact-field]')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel(fact);
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      saveOne();
    }
  }

  function select<K extends 'type' | 'status'>(field: K, label: string, options: Record<string, string>) {
    return <select className={'cell-input' + (field === 'type' ? ' fact-type' : '')} data-fact-field={field}
      aria-label={id + ' ' + label} disabled={deleted} value={current[field] ?? ''}
      onChange={e => edit(field, e.target.value as Fact[K])}>
      {!current[field] && <option value="" disabled>待选择</option>}
      {Object.entries(options).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
    </select>;
  }
  return <tr id={'card-' + id} data-fact-id={id} tabIndex={-1} onKeyDown={keyboard}
    className={[rowClasses[fact.action], dirty && 'has-draft', active && 'fact-current'].filter(Boolean).join(' ')}>
    <th scope="row"><span className="fid">{id}</span>{select('type', '类型', Object.fromEntries(types.map(t => [t, t])))}</th>
    <td><textarea className="cell-input fact-statement" rows={1} data-fact-field="text" disabled={deleted} aria-label={id + ' 规范陈述'}
      placeholder="填写事实" value={current.text} onChange={e => edit('text', e.target.value)} /></td>
    <td><textarea className="cell-input fact-quote" rows={1} data-fact-field="verbatim" disabled={deleted}
      aria-label={id + ' 原文摘录'} aria-description="长摘录默认预览三行，聚焦后展开全文" placeholder="填写摘录"
      value={current.verbatim ?? ''} onChange={e => edit('verbatim', e.target.value)}
      onBlur={e => { e.currentTarget.scrollTop = 0; }} />
      {(added || fact.reportId) && <button className="source-link report-jump" id={added ? 'editingReportSource' : undefined}
        title={sourceLabel} aria-label={id + ' 对照来源报告'} onClick={() => useUI.getState().focusFact(id, true)}>{sourceLabel}</button>}
    </td>
    <td className="fact-controls-cell">
      <div className="fact-choice">{select('status', '事实状态', statusLabels)}</div>
      <div className="fact-review-line" role="group" aria-label={id + ' 校验'}>
        <span className="actstat">{dirty ? '待保存' : actionLabels[fact.action]}</span>
        <div className="row-actions review-actions"><button className={deleted ? 'muted' : 'danger'}
          onClick={() => { toggleDeletion(fact, review, beforeDeletion); refreshRow(id); }}>{deleted ? '撤销删除' : '删除'}</button></div>
        <div className="row-actions draft-actions"><button onClick={saveOne}>保存</button>
          <button className="muted" onClick={() => cancel(fact)}>取消</button></div>
      </div>
    </td>
  </tr>;
}

// 无预抽结果时，右侧直接列出本例所有报告。第一条事实创建后恢复校验表。
function ReportIndex() {
  const current = useUI(s => s.reportJump?.id);
  return <section className="report-index" aria-label="本例报告目录">
    <h3>报告目录<span>点击定位原文 · 共 {data.reports.length} 份</span></h3>
    <div className="index-rows">
      {data.reports.map((r, i) => <button key={r.id} aria-current={r.id === current ? 'true' : undefined}
        onClick={() => useUI.setState({ reportJump: { id: r.id }, sidebarCollapsed: false, evidenceEnabled: true })}>
        <span>{i + 1}</span>
        <time dateTime={r.date || undefined}>{r.date || '日期未注明'}</time>
        <b>{r.date ? r.title.slice(10).replace(/^[-_ ]+/, '') || r.title : r.title}</b><span aria-hidden="true">›</span>
      </button>)}
    </div>
  </section>;
}

export function FactReview() {
  useEffect(holdQuoteDuringClick, []);
  const locator = useRef<HTMLSelectElement>(null);
  const id = useUI(s => s.factId);
  useUI(s => s.factVersion);
  const { rows, page, pageCount } = pageFor(facts, id);
  const prev = pageTarget(facts, page - 1);
  const next = pageTarget(facts, page + 1);
  const todo = rows.some(f => f.action === 'pending' || f.id === review.newId || review.drafts.has(f.id));
  const count = '第 ' + (page + 1) + ' / ' + pageCount + ' 页 · 共 ' + facts.length + ' 条';
  const types = [...new Set([...standardTypes, ...facts.map(f => f.type)])].filter(Boolean);
  function turn(target?: string, confirm = false) {
    if (confirm && !save(rows, true)) return;
    flushSync(() => {
      if (target) useUI.getState().focusFact(target);
      if (confirm) useUI.getState().refreshFacts();
    });
    // 翻页后回到表格上方的定位框，方便从新一页首行继续核对。
    if (target) {
      locator.current?.scrollIntoView({ block: 'start' });
      locator.current?.focus({ preventScroll: true });
    }
    if (confirm) toast(rows.length + ' 条事实已校验');
  }

  return <>
    <FactStats />
    {!!facts.length && <label className="fact-locator">定位事实
      <select ref={locator} className="sel" value={'card-' + id} onChange={e => useUI.getState().focusFact(e.target.value.slice(5), true)}>
        {facts.map((f, i) => <option key={f.id} value={'card-' + f.id}>{i + 1} / {facts.length} · {f.id} {review.drafts.get(f.id)?.type ?? f.type}</option>)}
      </select>
    </label>}
    {!facts.length ? <><button className="add-btn fact-add" onClick={addFact}>＋ 添加事实</button><ReportIndex /></> :
    <div className="fact-table-scroll" role="region" aria-label="事实校验表，可横向滚动" tabIndex={0}>
      <table className="fact-table" aria-label="事实池校验">
        <colgroup><col className="col-id" /><col /><col className="col-quote" /><col className="col-review" /></colgroup>
        <thead><tr><th scope="col">编号/类型</th><th scope="col" className="statement-heading">规范陈述</th>
          <th scope="col">原文摘录 / 来源<span className="quote-hint">点击展开</span></th>
          <th scope="col" className="fact-controls-cell">事实状态 / 校验</th>
        </tr></thead>
        <tbody>{rows.map(f => <FactRow key={f.id} fact={f} active={id === f.id} types={types} />)}</tbody>
        <tfoot><tr><td colSpan={4}><button className="add-btn fact-add" onClick={addFact}><span>{data.example ? '＋ 补充模型漏抽的事实' : '＋ 添加事实'}</span></button></td></tr></tfoot>
      </table>
    </div>}
    {!!facts.length && <nav className="ui-nav card-nav fact-pages" aria-label="事实分页">
      {pageCount > 1 && <>
        <button className="ui-btn" disabled={!prev} onClick={() => turn(prev)}>← 上一页</button>
        <span className="page-count" aria-live="polite">{count}</span>
      </>}
      <button className="ui-btn" id="confirmFactPage" disabled={!todo && !next} onClick={() => turn(next, true)}>
        {next ? (todo ? '确认并下一页' : '下一页 →') : (todo ? '确认本页' : '本页已校验')}
      </button>
    </nav>}
  </>;
}
