import { useDeferredValue, useLayoutEffect, useRef, useState } from 'react';
import { data, editor, facts, state } from './engine';
import { EvidencePanel, openReports } from './reports/Reports';
import { referenceNote } from './references/basis';
import { toast, useUI } from './store';

export function toggleSide(side: 'left' | 'right') {
  const current = useUI.getState();
  if (side === 'left' && current.page === 1) {
    useUI.setState({ sidebarCollapsed: !current.sidebarCollapsed });
  } else {
    useUI.setState({ [side]: !current[side] });
    if (side === 'left' && !current.left && matchMedia('(max-width:850px)').matches) {
      requestAnimationFrame(() => document.getElementById('leftStack')?.scrollIntoView({ block: 'start' }));
    }
  }
}

export function FactSidebar() {
  // 核对原文与给结论选证据使用独立的筛选条件，避免上一页的搜索挡住事实。
  const page = useUI(s => s.page);
  const review = page === 1;
  const clinical = page === 2;
  const homeFilter = useState('全部');
  const clinicalFilter = useState('全部');
  const homeSearch = useState('');
  const clinicalSearch = useState('');
  const [filter, setFilter] = clinical ? clinicalFilter : homeFilter;
  const [search, setSearch] = clinical ? clinicalSearch : homeSearch;
  const [poolOpen, setPoolOpen] = useState(false);
  const stack = useRef<HTMLElement>(null);
  const q = useDeferredValue(search.trim().toLowerCase());
  const selected = useUI(s => s.selected);
  const focus = useUI(s => s.factId);
  const clinicalId = useUI(s => s.clinicalId);
  // 填写整组待补充事项时，事实池只供查阅。
  const pending = clinicalId === 'pending';
  useUI(s => s.revision);
  const card = clinical && !pending ? state.judgments.find(c => c.id === clinicalId) ?? state.judgments[0] : undefined;
  const evidence = useUI(s => s.evidenceEnabled);
  const sidebarCollapsed = useUI(s => s.sidebarCollapsed);
  const toggle = useUI(s => s.toggleFact);
  const locate = useUI(s => s.focusFact);
  useUI(s => s.factVersion);
  const split = review && !sidebarCollapsed && facts.length > 0;
  // 只折叠首页下半栏。收起原文时，事实池可以使用整栏。
  const folded = split && evidence && !poolOpen;
  useLayoutEffect(() => {
    if (!split) return;
    const column = stack.current!;
    const desktop = matchMedia('(min-width:851px)');
    // 顶栏可换行，滚动后侧栏又会吸顶。按实际可用高度把展开入口留在视口底部。
    function fitColumn() {
      if (!desktop.matches) return;
      const top = Math.max(16, Math.round(column.getBoundingClientRect().top));
      column.style.setProperty('--stack-top', top + 'px');
    }
    const observer = new ResizeObserver(fitColumn);
    observer.observe(document.querySelector('.topbar')!);
    fitColumn();
    window.addEventListener('scroll', fitColumn, { passive: true });
    window.addEventListener('resize', fitColumn);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', fitColumn);
      window.removeEventListener('resize', fitColumn);
      column.style.removeProperty('--stack-top');
    };
  }, [split]);
  function togglePool() {
    setPoolOpen(folded);
    if (!evidence) useUI.setState({ evidenceEnabled: true });
  }
  const pool = clinical ? facts.filter(editor.canLinkJudgmentFact) : facts;
  const types = ['全部', ...new Set(pool.map(f => f.type))];
  const currentFilter = types.includes(filter) ? filter : '全部';
  const items = pool.filter(f => (currentFilter === '全部' || f.type === currentFilter) && (!q || f.id.toLowerCase().includes(q) || f.text.toLowerCase().includes(q)));
  const title = <><span>{clinical ? '事实池' : '抽取事实池'}</span><span className="fid" id="factCount">
    {clinical ? pool.length + ' 条' : '已勾选 ' + selected.length + ' / ' + facts.length}
  </span></>;
  function link(id: string) {
    if (!card) return;
    const index = card.facts.indexOf(id);
    if (index < 0) card.facts.push(id);
    else card.facts.splice(index, 1);
    state.collapsed[card.id] = false;
    useUI.getState().refresh();
  }
  return <aside ref={stack} className="left-stack" id="leftStack" aria-label={clinical ? '临床结论事实池' : '病例原文与抽取事实'} data-pool-folded={folded}>
    {review && <EvidencePanel />}
    <div className="panel left">
      {review ? <h3 className="fact-pool-heading">
        <button type="button" className="fact-pool-toggle" aria-expanded={!folded} aria-controls="factTools factList" aria-describedby="factCount"
          aria-label={folded ? '展开抽取事实池' : '收起抽取事实池'} onClick={togglePool}>
          {title}
          <span className="fact-pool-action">{folded ? '展开' : '收起'}
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="m3.5 6 4.5 4.5L12.5 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
      </h3> : <h3>{title}
        <button id="close-fact-drawer" className="mini-btn" onClick={() => { toggleSide('left'); document.getElementById('leftToggle')?.focus(); }}>收起</button>
      </h3>}
      <div className="body" id="factTools" hidden={folded}>
        {!clinical && <button className="ui-btn report-entry" aria-haspopup="dialog" onClick={() => openReports()}>通读原始报告（{data.reports.length} 份）</button>}
        <input id="factSearch" className="search" aria-label="搜索事实" placeholder="搜索事实内容或 F-ID…" value={search} onChange={e => setSearch(e.target.value)} />
        <div className="chips" id="typeChips">
          {types.map(t => <button key={t} className={'chip' + (currentFilter === t ? ' on' : '')} aria-pressed={currentFilter === t} onClick={() => setFilter(t)}>{t}</button>)}
        </div>
        {clinical && <div className="link-current" role="status">{card
          ? <><b>{card.id}</b> 已关联 {card.facts.length} 条 · 点击关联或移除</>
          : <>正在填写待补充事项 · 事实池仅供查阅</>}</div>}
      </div>
      <div className="scroll body" id="factList" hidden={folded} tabIndex={0} aria-label="抽取事实列表" style={{ paddingTop: 0 }}>
        {items.map(f => {
          const checked = clinical ? Boolean(card?.facts.includes(f.id)) : selected.includes(f.id);
          const current = review && f.id === focus;
          const status = f.status === 'confirmed' ? <span className="fstatus st-ok">已确认</span>
            : <span className="fstatus st-no">{f.status === 'pending_result' ? '结果待回' : '未做'}</span>;
          const heading = <><span className="fid">{f.id}</span><span className="ftype">{f.type}</span></>;
          if (!review) return <button key={f.id} className={'fact fact-choice-link' + (checked ? ' sel' : '')}
            data-fact-id={f.id} disabled={clinical && !card} onClick={() => clinical ? link(f.id) : toggle(f.id)} aria-pressed={checked}>
            <span className="fh">{heading}
              {f.action === 'pending' && <span className="fact-pending">待校验</span>}
              {card && <span className="fact-select-mark">{checked ? '✓ 已关联' : '＋'}</span>}
            </span><span className="ftext">{f.text}{f.status !== 'confirmed' && status}</span>
          </button>;
          return <div key={f.id} className={'fact' + (current ? ' current' : '')} data-fact-id={f.id}
            onClick={e => { if (!(e.target as Element).closest('button')) locate(f.id, true); }}>
            <div className="fh">{heading}<button className="mini-btn fact-link-toggle" aria-label={'用于关联 ' + f.id}
              aria-pressed={checked} onClick={() => toggle(f.id)}>{checked ? '✓ 已勾选' : '勾选'}</button>
            </div>
            <button className="fact-pick ftext" aria-current={current || undefined} onClick={() => locate(f.id, true)}>{f.text} {status}</button>
          </div>;
        })}
        {!items.length && <div className="hint">无匹配事实</div>}
      </div>
    </div>
  </aside>;
}

async function copyName(name: string) {
  try {
    await navigator.clipboard.writeText(name);
    toast('已复制资料名称');
  } catch {
    toast('无法访问剪贴板，请选中资料名称复制');
  }
}

export function GuideSidebar() {
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLowerCase().replace(/[&＆]/g, '与'));
  const trial = useUI(s => s.page === 'B');
  const viewed = useUI(s => s.trialViewed);
  useUI(s => s.revision);
  const labels = editor.JUDGMENT_BASIS_TYPES;
  const items = state.cancer ? editor.referencesByCancer[state.cancer].filter(r => (r.name + ' ' + labels[r.type]).toLowerCase().includes(query)) : [];
  return <div className="panel right">
    <div className="body helper">
      <div className="notice" id="modeNotice">
        {trial ? <><b>B 轨 · 归因</b><br />查看平台机器方案。这是非盲对照，未评分。</> : viewed ?
          <><b>A 轨 · 草稿</b><br />本次已查看模拟报告，当前草稿不再属于盲态。</> :
          data.simulated && !data.example ? <><b>虚拟病例 · 自主练习</b><br />先对照原文校验事实，再填写临床结论和治疗方案。{data.id === 'sim-bc02' ? '留意哪些检查尚未完成，哪些已经送检。' : '分别核对两次复诊时的用药和症状变化。'}切换前请导出 JSON。</> :
          data.simulated ? <><b>AI 模拟病例 · 练习提示</b><br />先看 F019 的报告进度，再看 J006 为什么暂时无法判断。第三页对照放疗的先后顺序、内分泌治疗的两种结果和骨健康的待评估项。所有内容仅作标注演示。</> :
          data.example ? <><b>A 轨 · 预填示例</b><br />核对事实依据和各方案所属的分支，分清哪些信息在门诊时已知，哪些是后来补充的。本例为非盲示例，预填内容待医生核对。</> :
          <><b>病例标注</b><br />核对报告中的日期和来源。未记录的信息请保留为未知。</>}
      </div>
      <h4>参考资料速查</h4>
      <input id="gSearch" className="search" aria-label="搜索参考资料" placeholder="搜索名称或资料类型…" value={search} onChange={e => setSearch(e.target.value)} />
      <div id="guideList">
        {items.length ? items.map(r => <div className="gitem" key={r.name}><b>{r.name}</b>
          <div className="reference-links"><span>{[labels[r.type], referenceNote(r, data.visitDate)].filter(Boolean).join(' · ')}</span><a href={r.url} target="_blank" rel="noopener noreferrer">查看出处 ↗</a>
            <button className="mini-btn" data-name={r.name} onClick={() => copyName(r.name)}>复制名称</button>
          </div>
        </div>) : <p className="hint">{!state.cancer ? '请先在首页选择癌种' : query ? '没有匹配的资料' : '本癌种暂无预置资料'}</p>}
      </div>
    </div>
  </div>;
}
