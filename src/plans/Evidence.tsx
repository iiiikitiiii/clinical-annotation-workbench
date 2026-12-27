import { editor, facts, state } from '../engine';
import { FactPicker } from '../clinical/FactPicker';
import { toast, useUI } from '../store';
import { Field, useBlock, type PlanFieldsProps } from './PlanFields';

export function Evidence(props: PlanFieldsProps & { inherited?: string[] }) {
  const { plan, refresh } = props;
  const inherited = props.inherited ?? [];
  const { editing, toggle } = useBlock(props, 'ev');
  const selected = useUI(s => s.selected);
  const available = facts.filter(f => selected.includes(f.id) && !plan.facts.includes(f.id) && editor.canLinkJudgmentFact(f));
  function addFacts() {
    plan.facts.push(...available.map(f => f.id));
    refresh();
    toast('已关联 ' + available.length + ' 条事实');
  }

  if (editing) return <div className="rx-edit">
    <Field label="依据判断">
      {plan.basedOn.map(id => <span key={id} className="tag p">{id}
        <button className="x" aria-label={'移除 ' + id} onClick={() => { plan.basedOn = plan.basedOn.filter(v => v !== id); refresh(); }}>×</button>
      </span>)}
      <select className="sel" aria-label="选择依据判断" style={{ width: 'auto', display: 'inline-block' }} value=""
        onChange={e => { if (e.target.value) plan.basedOn.push(e.target.value); refresh(); }}>
        <option value="">+ 选判断…</option>
        {state.judgments.filter(j => editor.hasJudgmentText(j) && !inherited.includes(j.id) && !plan.basedOn.includes(j.id)).map(j =>
          <option key={j.id} value={j.id}>{j.id} · {editor.clinicalText(j)}</option>)}
      </select>
    </Field>
    <Field label="关联事实">
      <FactPicker item={plan} id={'plan-' + plan.id} onChange={refresh} />
      {!!available.length && <button className="mini-btn" onClick={addFacts}>+ 关联首页勾选的事实（{available.length}）</button>}
    </Field>
    <Field label="一句话理由"><input className="inp" aria-label="一句话理由" value={plan.reasoning ?? ''}
      placeholder="选填：说明哪些病例证据支持此方案" onChange={e => { plan.reasoning = e.target.value; refresh(); }} /></Field>
    <button className="mini-btn" onClick={toggle}>完成</button>
  </div>;

  return <div className="rx-view">
    <div className="li">
      {plan.basedOn.length ? plan.basedOn.filter(id => !inherited.includes(id)).map(id => <span className="ev" key={id}>{id}</span>) :
        !inherited.length && <span className="hint">未关联判断</span>}
      {plan.facts.slice(0, 3).map(id => <span className="ev" key={id} style={{ background: '#eef3fc', borderColor: '#b9d7ff', color: '#24578e' }}>{id}</span>)}
    </div>
    {plan.reasoning && <div className="li">一句话理由：{plan.reasoning}</div>}
    <button className="mini-btn" onClick={toggle}>✎ 编辑证据</button>
  </div>;
}
