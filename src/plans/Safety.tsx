import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { editor } from '../engine';
import type { SafetyNote, SafetyRule } from '../types';
import { Options, useBlock, type PlanFieldsProps } from './PlanFields';

const events = ['神经毒性', '骨髓抑制', '手足综合征', '腹泻', '肝毒性', '放射性胃炎', '恶心呕吐', '间质性肺炎', '其他'];

function Profiles({ plan, refresh }: PlanFieldsProps) {
  const owner = useRef<HTMLElement>(null);
  const [extra, setExtra] = useState(false);
  const targets = editor.safetyTargets(plan);
  const notes = plan.safetyNotes ?? [];
  const inherited = editor.coveredSafety(plan).filter(n => n.stageName !== undefined);

  // 引用的药物被删除时保留原 key，避免把处置规则转到另一种药物上。
  function select(label: string, value: string, change: (id: string) => void) {
    return <select className="sel" data-safety-pick="" aria-label={label} value={value}
      onChange={e => { change(e.target.value); refresh(); }}>
      {!targets.some(([id]) => id === value) && <option value={value}>原关联药物已移除，待重新关联</option>}
      {targets.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>;
  }
  function sequence() {
    return Math.max(plan.safetySeq ?? 0, ...notes.map(n => Number(n.id.split('-S').pop()) || 0));
  }
  function add() {
    plan.safetySeq = sequence() + 1;
    const id = plan.id + '-S' + String(plan.safetySeq).padStart(2, '0');
    (plan.safetyNotes ??= []).push({ id, text: '', subject: 'plan' });
    flushSync(() => { if (plan.safetyNotes.length > 3) setExtra(true); refresh(); });
    owner.current?.querySelector<HTMLTextAreaElement>('[data-safe-id="' + id + '"] textarea')?.focus();
  }
  function drop(id: string) {
    plan.safetySeq = sequence();
    plan.safetyNotes = notes.filter(note => note.id !== id);
    flushSync(refresh);
    owner.current?.querySelector<HTMLButtonElement>('.sm-add')?.focus();
  }
  function row(n: SafetyNote) {
    return <div className="sm-item" data-safe-id={n.id} key={n.id}>
      <div className="sm-item-hd"><span className="sm-id">{n.id}</span>
        {select('关联方案或药物 ' + n.id, n.subject || 'plan', value => { n.subject = value; })}
        <button className="mini-btn danger" aria-label={'移除安全管理条目 ' + n.id} onClick={() => drop(n.id)}>移除</button>
      </div>
      <textarea rows={2} className="ta" aria-label={'安全管理条目 ' + n.id} placeholder="按上方示例写一条处置规则"
        value={n.text} onChange={e => { n.text = e.target.value; refresh(); }} />
    </div>;
  }
  return <section className="sm-section" data-safety-owner={plan.id} aria-label="方案安全管理" ref={owner}>
    {!!inherited.length && <div className="sm-inherited"><b>阶段共用安全管理（无需重复）</b><ul className="sm-read">
      {inherited.map(n => <li key={n.id}><span className="sm-id">{n.id}</span> {n.text}
        {n.stageName && <span className="hint">（{n.stageName}共用）</span>}
        {n.planIds && <span className="hint">〔适用：{n.planIds.join('、') || '未选择'}〕</span>}
      </li>)}
    </ul></div>}
    <div className="plan-field-tip sm-instructions">
      {['检查与评估', '观察与随访'].includes(plan.plan_type) ? '仅记录本方案适用的安全注意事项，复发监测仍放在随访。' :
        <><b>不良反应处置 · 一条规则一行</b><div>关联方案或具体药物。在同一个框写清不良反应名称｜级别｜触发条件｜动作（继续、减量、暂停或永久停药）｜恢复规则。</div>
          <div>示例（占位，不是临床阈值）：骨髓抑制｜级别未明确｜中性粒细胞计数低于 X｜暂停｜回升至 Y 并经复评后恢复。</div>
          <div>未明确的写「未明确」。明确永久停药时，恢复规则写「不适用」。</div></>}
    </div>
    {notes.length ? notes.slice(0, 3).map(row) : <div className="hint">暂无条目，有需要时再添加。</div>}
    {notes.length > 3 && <details className="sm-more" open={extra} onToggle={e => setExtra(e.currentTarget.open)}>
      <summary>其他处置规则（{notes.length - 3} 条）</summary>{notes.slice(3).map(row)}
    </details>}
    <button className="mini-btn sm-add" onClick={add}>＋ 添加一条</button>
  </section>;
}

export function Safety(props: PlanFieldsProps) {
  const { plan, refresh } = props;
  const { editing, toggle } = useBlock(props, 'safety');
  const rules = plan.safetyRules ?? [];
  const complete = rules.filter(rule => rule.ae);
  function set(rule: SafetyRule, key: keyof SafetyRule, value: string) {
    rule[key] = value;
    refresh();
  }
  function add() {
    (plan.safetyRules ??= []).push({ ae: '', grade: '', trigger: '', action: '', recover: '' });
    refresh();
  }
  if (!editing) return <div className="rx-view">
    {complete.length ? complete.map((r, i) => <div key={i} className="li">• {[r.ae, r.grade, r.trigger, r.action, r.recover].filter(Boolean).join('｜')}</div>)
      : <div className="hint">尚未标注分级处置</div>}
    <button className="mini-btn" onClick={toggle}>✎ 编辑安全管理</button>
  </div>;

  return <div className="rx-edit">
    <div className="mini-tip">按具体药物、事件和分级填写处置及恢复条件，逐项核对适用的说明书或指南。</div>
    {rules.length ? rules.map((rule, i) => <div className="srule" key={i}>
      <Options label="不良事件" placeholder="选不良事件" options={events} value={rule.ae} change={v => set(rule, 'ae', v)} />
      <Options label="级别" placeholder="选级别" options={['G1', 'G2', 'G3', 'G4', 'G5']} value={rule.grade} change={v => set(rule, 'grade', v)} />
      <input className="inp" placeholder="触发条件（选填）" value={rule.trigger ?? ''} onChange={e => set(rule, 'trigger', e.target.value)} />
      <Options label="动作" placeholder="选动作" options={editor.RX_ACTIONS} value={rule.action} change={v => set(rule, 'action', v)} />
      <Options label="恢复" placeholder="选恢复规则" options={editor.RX_RECOVER} value={rule.recover} change={v => set(rule, 'recover', v)} />
      <button className="mini-btn danger" aria-label={'移除处置规则 ' + (i + 1)} onClick={() => { rules.splice(i, 1); refresh(); }}>×</button>
    </div>) : <div className="hint">暂无条目</div>}
    <button className="mini-btn" onClick={add}>+ 添加处置规则</button>
    <details className="ui-fold"><summary>按方案或药物补充处置</summary><div className="bd"><Profiles {...props} /></div></details>
    <button className="mini-btn" onClick={toggle}>完成</button>
  </div>;
}
