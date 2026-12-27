import { useRef, useState } from 'react';
import { editor, facts } from '../engine';
import type { Judgment, Plan } from '../types';
import { toast, useUI } from '../store';

export function FactPicker({ item, id, onChange }: { item: Judgment | Plan; id: string; onChange?: () => void }) {
  const changed = onChange ?? useUI.getState().refresh;
  const [checked, setChecked] = useState<string[]>([]);
  const picker = useRef<HTMLDetailsElement>(null);
  const choices = facts.filter(f => editor.canLinkJudgmentFact(f) && !item.facts.includes(f.id));
  const available = choices.filter(f => checked.includes(f.id));
  function add() {
    const ids = available.map(f => f.id);
    if (!ids.length) return;
    item.facts.push(...ids);
    setChecked([]);
    if (picker.current) {
      picker.current.open = false;
      picker.current.querySelector('summary')?.focus({ preventScroll: true });
    }
    changed();
    toast('已关联 ' + ids.length + ' 条事实');
  }
  return <>
    {choices.length ? <details id={'jfPicker-' + id} className="jf-options" ref={picker}>
      <summary id={'jfSummary-' + id}>选择关联事实（可多选）</summary>
      <div className="jf-menu" role="group" aria-label="可选择的事实">
        {choices.map(f => <label key={f.id} className="jf-option">
          <input type="checkbox" value={f.id} checked={checked.includes(f.id)}
            onChange={e => setChecked(e.target.checked ? [...checked, f.id] : checked.filter(k => k !== f.id))} />
          <b>{f.id}</b><span>{f.text}{f.action === 'pending' && <span className="jf-option-status">（待校验）</span>}</span>
        </label>)}
      </div>
      <div className="jf-menu-footer"><span id={'jfCount-' + id} role="status">已勾选 {available.length} 项</span>
        <button id={'jfSubmit-' + id} className="mini-btn" disabled={!available.length} onClick={add}>添加所选</button>
      </div>
    </details> : <div className="hint">没有其他可添加的事实</div>}
    <div className="jf-linked">
      {item.facts.length ? item.facts.map(key => {
        const f = facts.find(fact => fact.id === key);
        const suffix = !f ? '（事实不存在）' : f.action === 'rejected' ? '（事实已删除，请移除关联）' : f.action === 'pending' ? '（待校验）' : '';
        return <div className="jf-item" key={key}>
          <b>{key}</b><span className={!f || f.action === 'rejected' ? 'jf-rejected' : ''}>{f?.text}{suffix}</span>
          <button className="mini-btn danger" aria-label={'移除 ' + key} data-fact-id={key}
            onClick={() => { item.facts = item.facts.filter(v => v !== key); changed(); }}>移除</button>
        </div>;
      }) : <span className="hint">尚未关联事实</span>}
    </div>
  </>;
}
