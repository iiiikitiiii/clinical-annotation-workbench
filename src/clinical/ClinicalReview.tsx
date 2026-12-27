import { useReducer, useRef, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { editor, state } from '../engine';
import { DiagnosisFields, setCategory } from './DiagnosisFields';
import { BasisEditor } from '../references/BasisEditor';
import { toast, useUI } from '../store';
import type { Judgment } from '../types';
import { PendingEntry } from './PendingItems';
import { FactPicker } from './FactPicker';

const categoryHints: Record<string, string> = {
  [editor.diagnosisCategory]: '请填写诊断，核对分期、分型与本次评估的时间和标本是否一致。',
  '病灶评估': '判断具体病灶的性质或累及部位，与整体分期分开记录。',
  '治疗阶段': '记录当前治疗阶段、既往治疗线次或换线情况。',
  '疗效评估': '结合前后可比的检查结果，说明治疗后的变化。',
  '治疗决策': '记录某种治疗是否可行及其限制。具体治疗方案在下一步填写。',
};
const required = <span className="req">*</span>;
function title(item: Judgment) {
  if (item.fixed) return item.category;
  return item.text || (editor.isDiagnosis(item) ? '待填写诊断' : '待填写临床结论');
}

function Field({ label, children, htmlFor }: { label: ReactNode; children: ReactNode; htmlFor?: string }) {
  return <div className="row">
    {htmlFor ? <label className="lb" htmlFor={htmlFor}>{label}</label> : <div className="lb">{label}</div>}
    <div className="vl">{children}</div>
  </div>;
}

interface CardProps {
  item: Judgment;
  index: number;
  hidden: boolean;
  refresh(): void;
}

function Certainty({ item, index, refresh }: { item: Judgment; index: number; refresh: () => void }) {
  function newGap() {
    item.gaps.push({ id: editor.nextJudgmentGapId(item), item: '', accept: '' });
  }
  function select(value: string) {
    item.certainty = value;
    if (!editor.needsJudgmentGap(item)) editor.clearBranchSources(item.gaps.map(g => g.id));
    else if (!item.gaps.length) newGap();
    refresh();
  }
  function remove(i: number) {
    const [removed] = item.gaps.splice(i, 1);
    editor.clearBranchSources([removed.id]);
    refresh();
  }
  function add() {
    newGap();
    flushSync(refresh);
    document.querySelector<HTMLTextAreaElement>('#jcRows-' + index + ' .jc-gap-item:last-child textarea')?.focus();
  }

  return <>
    <div className="row"><div className="lb" id={'jcLabel-' + index}>判断确定性 {required}</div>
      <fieldset className="jc-picker" aria-labelledby={'jcLabel-' + index}>
        {editor.JUDGMENT_CERTAINTIES.map(([value, help]) => <label key={value} className="jc-choice" title={help}>
          <input type="radio" name={'jc-' + index} value={value} checked={item.certainty === value}
            aria-controls={'jcGap-' + index} onChange={() => select(value)} /><span>{value}</span>
        </label>)}
        <div className="hint">检查证据不足时，医生可结合已有病历和临床经验作出推断。请选择这条临床结论的可靠程度。</div>
      </fieldset>
    </div>
    <div className="row jc-gap" id={'jcGap-' + index} hidden={!editor.needsJudgmentGap(item)}>
      <div className="lb">不确定性说明 {required}</div>
      <div className="vl"><div className="jc-gap-rows" id={'jcRows-' + index}>
        {item.gaps.map((gap, i) => <div className="jc-gap-item" key={gap.id}>
          <label>不确定原因 {required}<textarea className="ta" placeholder="哪些证据缺失、不足或相互冲突？"
            value={gap.item} onChange={e => { gap.item = e.target.value; refresh(); }} /></label>
          <label>进一步判定条件 {required}<textarea className="ta" placeholder="补齐后，什么结果支持、排除或仍不足以判断？"
            value={gap.accept} onChange={e => { gap.accept = e.target.value; refresh(); }} /></label>
          <button className="mini-btn danger" aria-label={'移除第 ' + (i + 1) + ' 条不确定性说明'} onClick={() => remove(i)}>移除</button>
        </div>)}
        {!item.gaps.length && <span className="hint">请至少填写一组不确定原因及进一步判定条件。</span>}
      </div>
      <button className="mini-btn" onClick={add}>+ 添加一组说明</button></div>
    </div>
  </>;
}

function Card({ item, index, hidden, refresh }: CardProps) {
  const combined = editor.isDiagnosis(item);
  const diagnosis = combined && item.fixed;
  const fixed = item.fixed;
  const prior = fixed && item.category === '前序治疗';
  const next = fixed && item.category === '下一治疗阶段';
  const movable = !fixed && !state.judgments[index - 1].fixed;
  const id = item.id;
  const done = editor.jDone(item);
  const reasonId = 'judgmentReason-' + index;
  const open = !state.collapsed[id];
  function activate() {
    const ui = useUI.getState();
    if (ui.clinicalId !== id) useUI.setState({ clinicalId: id });
  }
  const categoryField = !fixed && <Field label="类别" htmlFor={'gap-category-' + id}>
    <select className="sel" id={'gap-category-' + id} aria-label="判断类别" value={item.category}
      onChange={e => { setCategory(item, e.target.value); refresh(); }}>
      <option value="" disabled>请选择判断类别</option>
      {editor.clinicalCategories.map(c => <option key={c}>{c}</option>)}
    </select>
    {categoryHints[item.category] && <div className="hint">{categoryHints[item.category]}</div>}
  </Field>;
  return <details className={'card review-card judgment-card' + (hidden ? ' ui-hidden' : '')}
    id={'card-' + id} data-id={id} open={open} onFocusCapture={activate} onPointerDownCapture={activate}
    onToggle={e => {
      if (e.currentTarget.open === open) return;
      state.collapsed[id] = !e.currentTarget.open;
      refresh();
    }}>
    <summary className="hd">
      <span className="fold-btn" aria-hidden="true" />
      <span className={done ? 'done-badge' : 'todo-badge'}>{done ? '✓ 已完成' : '填写中'}</span>
      <span className="cid">{id}</span><span className="ttl">{!fixed && !open && combined ? editor.clinicalText(item) || title(item) : title(item)}</span>
      <span className="fsub">{fixed
        ? editor.hasJudgmentText(item) ? editor.clinicalText(item) : '待填写'
        : '类别 ' + (item.category || '未选择') + ' · 事实 ' + item.facts.length + ' 条 · 不确定性说明 ' + editor.activeJudgmentGaps(item).length + ' 条'}</span>
      {movable && <button className="mini-btn move-judgment" aria-label={'上移 ' + id}
        onClick={e => { e.preventDefault(); editor.moveJ(index, -1); }}>↑</button>}
      {!fixed && <button className="mini-btn danger" aria-label={'删除临床结论 ' + id}
        onClick={e => { e.preventDefault(); editor.delJ(index); }}>删除</button>}
    </summary>
    <div className="bd">
      <Field label={<>{combined ? '诊断' : prior ? '治疗经过' : next ? '治疗阶段' : '临床结论'} {required}</>} htmlFor={'judgment-' + id}>
        {prior ? <textarea id={'judgment-' + id} className="ta" rows={3}
          placeholder="按时间顺序填写已接受的治疗，包括阶段、手术、用药、剂量、周期及疗效。"
          value={item.text} onChange={e => { item.text = e.target.value; refresh(); }} />
          : <input id={'judgment-' + id} className="inp"
            placeholder={combined ? '填写本次临床诊断' : next ? '如术后辅助、一线治疗或暂无法确定' : '填写临床结论'}
            value={diagnosis ? editor.diagnosisInput(item) : item.text} onChange={e => {
              if (diagnosis) editor.editDiagnosis(item, e.target.value);
              else item.text = e.target.value;
              refresh();
            }} />}
      </Field>
      {combined && <>
        <Field label="分期"><DiagnosisFields item={item} part="stage" refresh={refresh} /></Field>
        <Field label="分型"><DiagnosisFields item={item} part="subtype" refresh={refresh} /></Field>
      </>}
      {categoryField}
      <Field label={<>关联事实 {required}</>}>
        <FactPicker item={item} id={String(index)} />
        <div className="hint">可直接点击事实池中的条目关联。请在首页核对标为「待校验」的事实。</div>
      </Field>
      <Field label="判断理由" htmlFor={reasonId}>
        <textarea id={reasonId} className="ta"
          placeholder={prior ? '哪些记录支持治疗经过和疗效判断？' :
            next ? '哪些事实支持进入这个阶段？仍有哪些不确定因素？' :
            '写明哪些事实支持这条判断，以及证据的局限。分期可分别说明 T、N、M。'}
          value={item.reason ?? ''} onChange={e => { item.reason = e.target.value; refresh(); }} />
      </Field>
      <BasisEditor item={item} index={index} prefix="jb" />
      <Certainty item={item} index={index} refresh={refresh} />
    </div>
  </details>;
}

export function ClinicalReview() {
  const [, refresh] = useReducer(n => n + 1, 0);
  const navigation = useRef<HTMLDivElement>(null);
  const id = useUI(s => s.clinicalId);
  const all = useUI(s => s.showAllClinical);
  useUI(s => s.revision);
  // 所有待补充事项共用最后一个位置，M 编号仅标识方案引用的具体事项。
  const cards = [...state.judgments, { id: 'pending' }];
  const count = state.missingInformation.filter(editor.hasMissingInfoContent).length;
  const index = Math.max(0, cards.findIndex(c => c.id === id));
  function fold(collapse: boolean) {
    const targets = cards.filter(c => !collapse || ('category' in c ? editor.jDone(c) : count > 0));
    if (!targets.length) return toast('暂无已完成的卡片');
    targets.forEach(c => { state.collapsed[c.id] = collapse; });
    refresh();
  }
  function syncNavigation() {
    // 回到翻条栏时按可见高度定位。单纯滚动到事实池不应改变医生正在关联的结论。
    const bar = navigation.current;
    if (!all || !bar) return;
    const top = bar.getBoundingClientRect().bottom;
    let active = id, mostVisible = 0;
    for (const item of cards) {
      const rect = document.getElementById('card-' + item.id)?.getBoundingClientRect();
      if (!rect) continue;
      if (rect.top >= window.innerHeight) break;
      // 完整可见的当前卡优先，尤其是刚折叠、只剩标题的卡片。
      if (item.id === id && rect.top >= top && rect.bottom <= window.innerHeight) return;
      const visible = Math.min(window.innerHeight, rect.bottom) - Math.max(top, rect.top);
      if (visible > mostVisible) {
        active = item.id;
        mostVisible = visible;
      }
    }
    if (active !== id) useUI.setState({ clinicalId: active });
  }
  function select(i: number, showAll = false) {
    const target = cards[i];
    if (!target) return;
    // 查看全部从首条开始，翻条和下拉定位则直接打开目标，事实池共用同一条目。
    if (!showAll) state.collapsed[target.id] = false;
    flushSync(() => {
      useUI.setState({ clinicalId: target.id, showAllClinical: showAll });
      refresh();
    });
    // 卡片高度差异很大，保留可连续点击的导航，同时让新标题进入视口。
    const heading = document.getElementById('card-' + target.id)?.querySelector('summary');
    const bar = navigation.current;
    if (!heading || !bar) return;
    const bounds = heading.getBoundingClientRect();
    if (bounds.top < bar.getBoundingClientRect().bottom || bounds.bottom > window.innerHeight) {
      heading.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }
  function addJudgment() {
    const key = editor.createJudgment();
    flushSync(() => useUI.setState({ clinicalId: key }));
    document.getElementById('judgment-' + key)?.focus({ preventScroll: true });
    document.getElementById('card-' + key)?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  return <>
    <div className="unified-callout"><span className="unified-callout-tag">标注目标</span>
      <div>依次填写目前诊断、前序治疗和下一治疗阶段。可按需添加其他临床结论。
        待补充事项可留空。具体治疗方案请在下一步「方案标注」填写。</div>
    </div>
    <div className="toolbar fold-tools">
      <span>已完成的条目可折叠</span>
      <button className="mini-btn" onClick={() => fold(true)}>折叠全部已完成</button>
      <button className="mini-btn" onClick={() => fold(false)}>展开全部</button>
      <span className="fold-count" aria-live="polite">已折叠 {cards.filter(c => state.collapsed[c.id]).length} / {cards.length}</span>
    </div>
    <div className="ui-nav card-nav" ref={navigation} onPointerEnter={syncNavigation}
      onPointerDownCapture={syncNavigation} onFocusCapture={syncNavigation}>
      <button className="ui-btn" disabled={!index} onClick={() => select(index - 1)}>← 上一条</button>
      <select className="sel" aria-label="选择标注条目" value={'card-' + cards[index].id}
        onChange={e => select(e.target.selectedIndex)}>
        {cards.map((card, i) => <option key={card.id} value={'card-' + card.id}>{i + 1} / {cards.length} · {'category' in card
          ? card.id + ' ' + title(card) : '待补充事项（' + (count ? count + ' 项' : '选填') + '）'}</option>)}
      </select>
      <button className="ui-btn" disabled={index === cards.length - 1} onClick={() => select(index + 1)}>下一条 →</button>
      <button className="ui-btn" onClick={() => select(all ? index : 0, !all)}>{all ? '单条聚焦' : '查看全部'}</button>
    </div>
    {state.judgments.map((item, i) =>
      <Card key={item.id} item={item} index={i} hidden={!all && index !== i} refresh={refresh} />)}
    <PendingEntry count={count} hidden={!all && index !== cards.length - 1} refresh={refresh} />
    <div className="judgment-add-actions">
      <button className="add-btn" onClick={addJudgment}>+ 添加临床结论</button>
      {!all && index !== cards.length - 1 && <button className="add-btn" onClick={() => {
        select(cards.length - 1);
        document.getElementById('pending-items')?.focus();
      }}>填写待补充事项</button>}
    </div>
  </>;
}
