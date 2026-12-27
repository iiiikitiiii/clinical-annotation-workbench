import { useReducer, useRef } from 'react';
import { flushSync } from 'react-dom';
import { editor, state } from '../engine';
import { useUI } from '../store';
import type { ExistingIssue, Plan } from '../types';

const fields = [
  ['problem', '已有问题', '填写本例已出现的不良反应或需要处理的合并症'],
  ['action', '处置措施', '针对这个问题，目前如何处理？'],
  ['management', '后续管理', '后续需观察什么、何时复查或再次评估？'],
] as const;

function planLabel(plan: Plan) {
  return plan.id + ' · ' + (plan.text?.trim() || '未命名方案');
}

function IssuePlans({ issue, refresh }: { issue: ExistingIssue; refresh(): void }) {
  const { id, planIds } = issue;
  const available = state.plans.filter(p => !planIds.includes(p.id));
  const picker = useRef<HTMLSelectElement>(null);
  const label = <>关联方案 <small>选填</small></>;
  return <div className="row">
    {available.length ? <label className="lb" htmlFor={'care-plan-' + id}>{label}</label> : <span className="lb">{label}</span>}
    <div className="pz-refs care-plans">
      {!state.plans.length && <span className="hint">暂无已建方案，可稍后关联</span>}
      {planIds.map(pid => {
        const plan = state.plans.find(p => p.id === pid);
        return <span className="pz-ref" key={pid}>
          <button type="button" className="pz-ref-open" id={'care-link-' + id + '-' + pid}
            disabled={!plan} onClick={() => editor.openPlanCard(pid)}>
            {plan ? planLabel(plan) : pid + '（关联失效）'} <span aria-hidden="true">↗</span>
          </button>
          <button type="button" className="pz-unlink" aria-label={'解除关联 ' + pid} onClick={() => {
            issue.planIds = planIds.filter(key => key !== pid);
            flushSync(refresh);
            picker.current?.focus();
          }}>×</button>
        </span>;
      })}
      {!!available.length && <select className="sel" id={'care-plan-' + id} aria-label={'关联方案 ' + id} ref={picker}
        value="" onChange={e => {
          const pid = e.target.value;
          if (!available.some(p => p.id === pid)) return;
          planIds.push(pid);
          flushSync(refresh);
          if (!picker.current) document.getElementById('care-link-' + id + '-' + pid)?.focus();
        }}>
        <option value="" disabled>＋ 关联已有方案</option>
        {available.map(p => <option key={p.id} value={p.id}>{planLabel(p)}</option>)}
      </select>}
    </div>
  </div>;
}

// 仅刷新本区。已有问题处置与治疗阶段独立，编辑时不应重建下方正在填写的任务。
export function ExistingIssues() {
  useUI(s => s.planVersion);
  const [, refresh] = useReducer(n => n + 1, 0);
  const addButton = useRef<HTMLButtonElement>(null);
  const issues = state.existingIssues;
  function add() {
    const id = editor.createExistingIssue();
    flushSync(refresh);
    document.getElementById('care-problem-' + id)?.focus({ preventScroll: true });
    document.getElementById('care-' + id)?.scrollIntoView({ block: 'nearest' });
  }
  function remove(issue: ExistingIssue) {
    if (editor.hasIssueContent(issue) && !window.confirm('删除 ' + issue.id + ' 的问题、处置措施和后续管理？已关联的方案会保留。')) return;
    const index = issues.indexOf(issue);
    if (index < 0) return;
    issues.splice(index, 1);
    delete state.collapsed[issue.id];
    flushSync(refresh);
    const next = issues[index] ?? issues[index - 1];
    if (next) document.getElementById('care-toggle-' + next.id)?.focus();
    else addButton.current?.focus();
  }
  return <section className="care-list" aria-labelledby="care-title">
    <header className="care-header">
      <h3 id="care-title">已有不良反应及合并症处置</h3>
      <span className="pz-cnt" aria-live="polite">{issues.length} 条</span>
      <button type="button" className="mini-btn" ref={addButton} onClick={add}>+ 添加问题</button>
    </header>
    {issues.map(issue => {
      const { id, problem, planIds } = issue;
      const open = !state.collapsed[id];
      return <div className="care-item" key={id} id={'care-' + id} role="group" aria-label={'已有问题 ' + id}>
        <div className="care-head">
          <button type="button" className="care-toggle" id={'care-toggle-' + id}
            aria-expanded={open} aria-controls={'care-fields-' + id}
            onClick={() => { state.collapsed[id] = open; refresh(); }}>
            <span className="rx-id">{id}</span>
            <b>{problem.trim() || '待填写已有问题'}</b>
            {!!planIds.length && <span className="care-count">关联 {planIds.length} 个方案</span>}
          </button>
          <button type="button" className="mini-btn danger" aria-label={'删除已有问题 ' + id}
            onClick={() => remove(issue)}>删除</button>
        </div>
        <div className="care-fields" id={'care-fields-' + id} hidden={!open}>
          {fields.map(([key, label, hint]) => {
            const inputId = 'care-' + key + '-' + id;
            return <div className="row" key={key}>
              <label className="lb" htmlFor={inputId}>{label}</label>
              <textarea className="ta" rows={key === 'problem' ? 1 : 2} id={inputId} value={issue[key]}
                placeholder={hint} onChange={e => { issue[key] = e.target.value; refresh(); }} />
            </div>;
          })}
          <IssuePlans issue={issue} refresh={refresh} />
        </div>
      </div>;
    })}
  </section>;
}
