import { Pathway, isPathway103, showDecision103 } from './plans/pathway/Pathway';
import { useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { data, editor, facts, state } from './engine';
import { ClinicalReview } from './clinical/ClinicalReview';
import { FactReview } from './facts/FactReview';
import { Plans } from './plans/Plans';
import { PlanSidebar } from './plans/PlanSidebar';
import { TrialSearch } from './reports/ReportSearch';
import { openReports, ReportsDialog } from './reports/Reports';
import { FactSidebar, GuideSidebar, toggleSide } from './Sidebar';
import { navigate, selectCancer, stepNames, steps, toast, useUI } from './store';
import { DraftNotice, DraftStatus, sharedDraft } from './DraftStatus';

function Steps({ top = false }: { top?: boolean }) {
  const page = useUI(s => s.page);
  return <nav className={top ? 'steps-top' : 'steps'} id={top ? 'stepsTop' : 'steps'} aria-label="标注步骤">
    {page === 'B' ? top && <span className="st-top on">模拟试评</span> :
      steps.map(step => {
        const symbol = step < page ? '✓' : step;
        const cls = step < page ? ' done' : step === page ? ' on' : '';
        return <button key={step} className={(top ? 'st-top' : 'step') + cls} aria-current={step === page ? 'step' : undefined}
          onClick={() => navigate(step)}>
          {top ? symbol + ' ' : <span className="n">{symbol}</span>}{stepNames[step - 1]}
        </button>;
      })}
  </nav>;
}

function CasePicker() {
  const { catalog, id } = data;
  if (data.simulated && catalog.length === 1) return null;
  // 上下例只切换同一组，正式标注与虚拟练习分别导航。
  const regular = catalog.filter(item => !item.simulated);
  const simulations = catalog.filter(item => item.simulated);
  const queue = data.simulated ? simulations : regular;
  const index = queue.findIndex(item => item.id === id);
  const choices = (example: boolean) => regular.filter(item => item.example === example).map(item =>
    <option key={item.id} value={item.id}>{example ? '示例 · ' : ''}{item.id} · {item.count} 份{item.start === 'ai' ? ' · AI 起稿' : item.start === 'facts' ? ' · 仅预抽' : ''}</option>);
  async function select(next: string) {
    if (next === id) return;
    // 必须等本病例的最后一笔修改得到服务器确认，才能打开另一例。
    if (sharedDraft?.hasUnsaved() && !await sharedDraft.flush()) {
      toast('本页修改尚未同步，已暂停切换病例。');
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('case', next);
    url.hash = '';
    location.assign(url.href);
  }
  return <nav aria-label="病例导航" className="case-picker">
    <button type="button" aria-label="上一例" title="上一例" disabled={index <= 0}
      onClick={() => select(queue[index - 1].id)}>‹</button>
    <select aria-label="切换病例" value={id} onChange={e => select(e.currentTarget.value)}>
      {regular.some(item => !item.example) && <optgroup label="标注病例">{choices(false)}</optgroup>}
      {regular.some(item => item.example) && <optgroup label="示例">{choices(true)}</optgroup>}
      {!!simulations.length && <optgroup label="虚拟病例 · 乳腺癌">
        {simulations.map(item => <option key={item.id} value={item.id}>
          {item.example ? '术后辅助 · 完整示例' : item.id === 'sim-bc02' ? '初诊评估 · 仅预抽' : '术后随访 · 仅预抽'}
        </option>)}
      </optgroup>}
    </select>
    <button type="button" aria-label="下一例" title="下一例" disabled={index < 0 || index >= queue.length - 1}
      onClick={() => select(queue[index + 1].id)}>›</button>
  </nav>;
}

function Header() {
  useUI(s => s.revision);
  const trial = useUI(s => s.page === 'B');
  const viewed = useUI(s => s.trialViewed);
  const aiStart = data.catalog.find(item => item.id === data.id)?.start === 'ai';
  return <div className="topbar">
    <h1>标注员工作台</h1>
    <CasePicker />
    <details className="case-meta">
      <summary>{data.simulated ? 'AI 模拟 ' : data.example ? '示例 ' : '病例 '}<span id="case-id">{data.id}</span>
        {data.example && !data.simulated && '（来源 case30）'} · <span id="case-cancer-name">{state.cancer || '癌种待选择'}</span>
        {aiStart && <strong className="visit-note">AI 起稿，需医生复核</strong>}
        {data.visitDate && <strong className="visit-date">本次评估基准：<time dateTime={data.visitDate}>{data.visitDate}</time> 门诊</strong>}
        {sharedDraft ? <DraftStatus draft={sharedDraft} /> :
          <span className="visit-note">{data.simulated ? '仅供练习，刷新后重置。可导出 JSON。' : '标注仅保留在当前页面，切换前请导出 JSON。'}</span>}
      </summary>
      {data.visitDate && <>评价当时的方案，只看这次门诊时已知的信息。之后的检查结果仅用于复评。<br /></>}
      <span id="modeDesc">
        {trial ? 'B 轨：查看模拟报告与试评归因' : viewed ? 'A 轨：已查看模拟报告，当前草稿不再属于盲态' :
          data.simulated ? '病历和标注均为虚构，仅用于演示。修改不会写入共享草稿。' :
          data.example ? '示例含预填标注，内容待医生核对。' : '请对照原始病历逐项标注。'}
      </span>
    </details>
    <div className="spacer" />
    <Steps top />
    <div className="case-actions">
      <button className="ui-btn" aria-haspopup="dialog" onClick={() => openReports()}>原文</button>
      <button className="ui-btn export-json" onClick={() => editor.exportCaseJSON()} title="下载当前病例的标注数据">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 2v10m-4-4 4 4 4-4M3 13v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" />
        </svg>导出 JSON
      </button>
    </div>
  </div>;
}

// 复用工作台本身的定位功能。练习时可以修改或删除条目，避免跳转到不存在的记录。
function SimulationGuide() {
  useUI(s => s.revision);
  if (!data.example) {
    const firstVisit = data.id === 'sim-bc02';
    const links = firstVisit
      ? [['F006', '腋窝取样'], ['F009', '原位杂交']]
      : [['F007', '上次未查'], ['F010', '本次待回']];
    return <nav className="simulation-guide" aria-label="虚拟病例练习">
      <strong>{firstVisit ? '区分未做和结果待回' : '对照两次骨密度检查记录'}</strong>
      {links.map(([id, label]) => <button key={id} type="button" onClick={() => navigate(1, id)}
        disabled={!facts.some(f => f.id === id && f.action !== 'rejected')}>{id} {label}</button>)}
    </nav>;
  }
  const showDecision = () => {
    navigate(3);
    if (isPathway103()) showDecision103();
    else editor.openPlanStage('PT001', 'PT001-S2');
  };
  const task = state.paths.some(p => p.id === 'PT001' && p.stages.some(s => s.id === 'PT001-S2'));
  return <nav className="simulation-guide" aria-label="模拟病例的标注示例">
    <strong>内分泌治疗决策示例</strong>
    <button type="button" onClick={() => navigate(1, 'F019')} disabled={!facts.some(f => f.id === 'F019' && f.action !== 'rejected')}>F019 激素检查</button>
    <span aria-hidden="true">→</span>
    <button type="button" onClick={() => navigate(2, 'J006')} disabled={!state.judgments.some(j => j.id === 'J006')}>J006 绝经判断</button>
    <span aria-hidden="true">→</span>
    <button type="button" onClick={() => navigate(2, 'M001')} disabled={!state.missingInformation.some(m => m.id === 'M001')}>M001 待补充事项</button>
    <span aria-hidden="true">→</span>
    <button type="button" onClick={showDecision} disabled={!task}>查看方案分支</button>
  </nav>;
}

function Heading() {
  const page = useUI(s => s.page);
  const left = useUI(s => s.left);
  const right = useUI(s => s.right);
  const collapsed = useUI(s => s.sidebarCollapsed);
  const leftTitle = page === 3 ? '方案清单' : '事实池';
  useUI(s => s.revision);
  return <div className="ui-head">
    <h2 id="uiTitle">{page === 'B' ? '对照归因' : stepNames[page - 1]}</h2>
    <label className="case-cancer" hidden={page !== 1}>癌种<select id="caseCancer" value={state.cancer} onChange={e => selectCancer(e.target.value)}>
      {!state.cancer && <option value="" disabled>请选择癌种</option>}
      {editor.CANCERS.map(cancer => <option key={cancer}>{cancer}</option>)}
    </select></label>
    <button className="ui-btn" hidden={page === 'B'||(page===3&&isPathway103())} onClick={() => toggleSide('left')} id="leftToggle"
      aria-expanded={page === 1 ? !collapsed : left} aria-controls="leftStack">
      {page === 1 ? (collapsed ? '展开病历与事实' : '收起病历与事实') : (left ? '收起' : '展开') + leftTitle}
    </button>
    <button className="ui-btn" hidden={page === 'B'} onClick={() => toggleSide('right')} id="rightToggle">
      {right ? '收起指南与帮助' : '指南与帮助'}
    </button>
  </div>;
}

let trialScroll = 0;
function openTrial() {
  trialScroll = window.scrollY;
  state.mode = 'B';
  flushSync(() => useUI.setState({ page: 'B', left: false, right: false, trialViewed: true }));
  window.scrollTo(0, 0);
  document.getElementById('trial-back')?.focus({ preventScroll: true });
}
function Rules() {
  useLayoutEffect(() => {
    editor.renderRubrics();
    editor.loadCaseRubricExample().catch(() => toast('未能载入内置正向 Rubric'));
  }, []);
  return <div id="workspace" data-step="4" />;
}

function Workspace() {
  const page = useUI(s => s.page);
  if (page === 4) return <Rules />;
  return <div id="workspace" data-step={page}>
    {page === 1 && <FactReview />}
    {page === 2 && <ClinicalReview />}
    {page === 3 && !isPathway103() && <Plans />}
    {page === 'B' && <section className="mr-layout">
      <button id="trial-back" className="mini-btn" onClick={() => {
        navigate(4);
        window.scrollTo(0, trialScroll);
        document.getElementById('open-trial')?.focus({ preventScroll: true });
      }}>← 返回负向 Rubric</button>
      <article id="trial-report" className="mr-panel mr-report">
        <TrialSearch /><h3>平台机器方案 · 非盲参考</h3>
        <p>仅供对照，不是医生金标准。未进行试评或自动评分。</p>
        <div data-trial-text="" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{data.machineReport}</div>
      </article>
    </section>}
  </div>;
}

function Bottom() {
  const page = useUI(s => s.page);
  const previous = page !== 'B' && page > 1 ? steps[page - 2] : undefined;
  const next = page !== 'B' ? steps[page] : undefined;
  return <div id="uiBottom" className="ui-bottom">
    {page !== 'B' && <>
      <button className="ui-btn" disabled={!previous} onClick={() => previous && navigate(previous)}>
        ← 上一步{page === 3 ? ' · 临床结论' : page === 4 ? ' · 方案标注' : ''}
      </button>
      {next && <button className="ui-btn" onClick={() => navigate(next)}>
        下一步 · {stepNames[next - 1]}{page === 3 ? ' →' : ''}
      </button>}
      {page === 4 && <button id="open-trial" className="ui-btn" onClick={openTrial}>查看平台机器方案（非盲） →</button>}
    </>}
  </div>;
}

function Toast() {
  const message = useUI(s => s.message);
  return <div className="toast" id="toast" role="status" style={{ display: message ? 'block' : 'none' }}>{message}</div>;
}

export function App() {
  useUI(s => s.revision);
  const modern=isPathway103();
  useUI(s => s.factVersion);
  const page = useUI(s => s.page);
  const review = page === 1;
  const sidebar = useUI(s => s.sidebarCollapsed);
  const enabled = useUI(s => s.evidenceEnabled);
  const left = useUI(s => s.left);
  const right = useUI(s => s.right);
  const classes = ['layout', (page === 2 || page === 3) && 'annotation-layout', review && 'fact-review', review && !facts.length && 'reading-first', review && sidebar && 'fact-side-collapsed',
    review && !sidebar && enabled && 'show-evidence', left && !(modern && page===3) && 'show-left', right && 'show-right'].filter(Boolean).join(' ');
  return <>
    <Header />
    {sharedDraft && <DraftNotice draft={sharedDraft} />}
    <div className={classes}>
      {page === 3 ? (modern ? null : <PlanSidebar />) : <FactSidebar />}
      <div role="main">
        <Steps /><Heading />
        {data.simulated && <SimulationGuide />}
        {modern && <Pathway active={page===3} />}
        <Workspace /><Bottom />
      </div>
      <GuideSidebar />
    </div>
    <ReportsDialog />
    <Toast />
  </>;
}
