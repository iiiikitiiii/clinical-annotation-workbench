import { useState, type ReactNode } from 'react';
import { editor } from '../engine';
import { BasisEditor, BasisSummary } from '../references/BasisEditor';
import { basisEntries } from '../references/basis';
import { useUI } from '../store';
import type { Plan } from '../types';

export interface PlanFieldsProps {
  plan: Plan;
  refresh(): void;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="row"><div className="lb">{label}</div><div className="vl">{children}</div></div>;
}

interface OptionsProps {
  label: string;
  options: string[];
  placeholder?: string;
  value?: string;
  inline?: boolean;
  change(value: string): void;
}
export function Options({ label, options, placeholder = '请选择', value = '', inline, change }: OptionsProps) {
  return <select className="sel" aria-label={label} value={value} style={inline ? { width: 'auto', display: 'inline-block' } : undefined}
    onChange={e => change(e.target.value)}>
    <option value="">{placeholder}</option>
    {[...new Set([...options, value])].filter(Boolean).map(option => <option key={option}>{option}</option>)}
  </select>;
}

export function PatientChoices({ plan, refresh }: PlanFieldsProps) {
  return <>
    <Field label="本例治疗目标">
      <Options label="治疗目标" options={['根治', '姑息', '新辅助', '辅助', '巩固', '维持', '诊断']} value={plan.intent}
        change={v => { plan.intent = v; refresh(); }} />
    </Field>
    <Field label="推荐等级">
      <select className="sel" aria-label="推荐等级" value={plan.tier ?? ''}
        onChange={e => { plan.tier = e.currentTarget.value; refresh(); }}>
        <option value="">请选择</option>
        {editor.RECOMMENDATION_GRADES.map(grade => <option key={grade}>{grade}</option>)}
      </select>
    </Field>
  </>;
}

// 与阶段的固定展开一样，卡片的编辑状态跟随编号，切换路径或重排不重置。
export function useBlock({ plan, refresh }: PlanFieldsProps, name: string) {
  const key = 'rxEdit_' + plan.id + '_' + name;
  return {
    editing: !!editor.uiOpen[key],
    toggle() {
      editor.uiOpen[key] = !editor.uiOpen[key];
      refresh();
    },
  };
}

export function Classification({ plan, refresh }: PlanFieldsProps) {
  function choose(type: string) {
    const changed = plan.plan_type !== type;
    plan.plan_type = type;
    plan.type_confirmed = true;
    if (changed) {
      plan.subtypes = [];
      plan.subtype_link = '';
    }
    refresh();
    editor.netRefresh();
  }
  function subtype(value: string) {
    const index = plan.subtypes.indexOf(value);
    if (index < 0) plan.subtypes.push(value);
    else plan.subtypes.splice(index, 1);
    if (plan.subtypes.length < 2) plan.subtype_link = '';
    refresh();
    editor.netRefresh();
  }
  return <div className="classify">
    <div className="class-title">方案分类 <span className="req">*</span> <span className="hint">{plan.type_confirmed ? '已确认' : plan.plan_type ? '预填分类，可修改' : '请选择方案分类'}</span></div>
    <div className="type-grid">
      {Object.keys(editor.PLAN_TYPES).map(type => <button key={type} className={'type-choice' + (type === plan.plan_type ? ' active' : '')}
        aria-pressed={type === plan.plan_type} onClick={() => choose(type)}>{type}</button>)}
    </div>
    {plan.plan_type && <>
      <div className="hint">细分类型（可多选）</div>
      <div className="chips">
        {editor.PLAN_TYPES[plan.plan_type].map(type => <button key={type} className={'chip' + (plan.subtypes.includes(type) ? ' on' : '')}
          aria-pressed={plan.subtypes.includes(type)} onClick={() => subtype(type)}>{type}</button>)}
      </div>
      {plan.subtypes.length >= 2 && <label className="hint">本方案的细分类型关系
        <select aria-label="本方案的细分类型关系" className="sel" value={plan.subtype_link || '关系待确认'}
          onChange={e => { plan.subtype_link = e.target.value; refresh(); editor.netRefresh(); }}>
          <option>联合</option><option>关系待确认</option>
        </select> 只在已明确联合时选「联合」，否则不会在阶段中用「＋」。
      </label>}
    </>}
  </div>;
}

const drugFields = ['药物名称', '单次剂量', '剂量单位', '给药途径', '给药日', '给药频次'];

function Drugs({ plan, refresh }: PlanFieldsProps) {
  function changeDrug(index?: number) {
    // 移除药物后已有的基线和监测补充仍需核对，新药不能复用这些编号。
    const keys = [...plan.drugs.map(d => d.safetyKey), ...Object.keys(plan.safetyCases ?? {})];
    const previous = Math.max(plan.drugSeq ?? 0, ...keys.map(key => Number(key?.split('-')[1]) || 0));
    if (index === undefined) {
      plan.drugSeq = previous + 1;
      plan.drugs.push({ safetyKey: 'drug-' + plan.drugSeq });
    } else {
      plan.drugSeq = previous;
      plan.drugs.splice(index, 1);
    }
    refresh();
  }
  return <>
    <b>药物组成与给药</b>
    <div className="hint">给药途径按模板剂型预填，请核对实际使用的剂型。个体剂量由医生填写。</div>
    {plan.drugs.map((drug, i) => <div className="drug-box" key={drug.safetyKey}>
      <div className="toolbar"><b>药物 {i + 1}</b><button className="mini-btn danger" onClick={() => changeDrug(i)}>删除</button></div>
      <div className="fixed-drug-fields">{drugFields.map(k => <Field label={k} key={k}>
        <textarea className="ta" rows={1} aria-label={k} placeholder="待填写" value={drug[k] ?? ''}
          onChange={e => { drug[k] = e.target.value; if (k === '药物名称') useUI.getState().refreshPlans(); refresh(); }} />
      </Field>)}</div>
    </div>)}
    <button className="mini-btn" onClick={() => changeDrug()}>+ 添加药物</button>
  </>;
}

function detailValue(plan: Plan, field: string) {
  return plan.details[plan.plan_type]?.[field] ?? '';
}

export function SpecificFields({ plan, refresh }: PlanFieldsProps) {
  const type = plan.plan_type;
  function set(field: string, text: string) {
    const fields = plan.details[type] ??= {};
    if (typeof fields !== 'object') throw new Error('方案专属信息的字段类型不正确');
    fields[field] = text;
    refresh();
  }
  return <div className="rx-sec">
    <div className="fixed-detail-fields">{editor.TYPE_FIELDS[type].map(k => <label key={k}>{k}
      <textarea className="ta" rows={1} aria-label={k} value={detailValue(plan, k)}
        onChange={e => set(k, e.target.value)} />
    </label>)}</div>
    {editor.planIncludesDrugs(plan) && <Drugs plan={plan} refresh={refresh} />}
  </div>;
}

function SummaryLine({ label, children }: { label: string; children: ReactNode }) {
  return children ? <div><dt>{label}</dt><dd>{children}</dd></div> : null;
}

// 通用要求和药物补充沿用各自的安全记录。药名变化时只更新显示，不按名称重新关联。
function drugCheckTargets(plan: Plan) {
  const targets = new Map(editor.safetyTargets(plan).filter(([id]) => id !== 'plan')
    .map(([id, label]) => [id, label.replace(/^药物 · /, '')]));
  for (const [id, check] of Object.entries(plan.safetyCases ?? {})) {
    if (id === 'plan' || targets.has(id) || !(check.baseline || check.monitor)) continue;
    const index = plan.drugs.findIndex(drug => drug.safetyKey === id);
    targets.set(id, index < 0 ? '原关联药物已移除 · ' + id : '药物 ' + (index + 1) + '（待填名称）');
  }
  return [...targets];
}

type CheckField = 'baseline' | 'monitor';

export function FixedSummary({ plan }: { plan: Plan }) {
  const type = plan.plan_type;
  const details = (editor.TYPE_FIELDS[type] ?? []).filter(k => detailValue(plan, k) && (k !== '手术名称' || detailValue(plan, k) !== plan.text))
    .map(k => k + ' ' + detailValue(plan, k));
  const drugs = editor.planIncludesDrugs(plan) ? plan.drugs : [];
  const sources = basisEntries(plan);
  const safetyRef = editor.planSafetyReference(plan);
  const targets = drugCheckTargets(plan);
  function checkSummary(field: CheckField) {
    const common = plan.safetyCases?.plan?.[field];
    const extra = targets.filter(([id]) => plan.safetyCases?.[id]?.[field]?.trim());
    if (!common?.trim() && !extra.length) return null;
    return <>
      {common && <div className="check-text">{common}</div>}
      {extra.map(([id, name]) => <div className="check-text" key={id}><strong>{name}　</strong>{plan.safetyCases[id][field]}</div>)}
    </>;
  }
  const subtype = plan.subtypes.join(plan.subtype_link === '联合' ? '＋' : '、');
  return <dl className="fixed-summary">
    <SummaryLine label="方案分类">{[plan.scenario, type, subtype].filter(Boolean).join(' · ')}</SummaryLine>
    {drugs.length > 0 && <SummaryLine label="药物组成">{drugs.map(d => {
      const dose = [d['单次剂量'], d['剂量单位']].filter(Boolean).join(' ');
      const info = [dose, d['给药途径'], d['给药日'], d['给药频次']].filter(Boolean).join(' · ');
      return <div key={d.safetyKey}>{d['药物名称']}{info && <span>　{info}</span>}</div>;
    })}</SummaryLine>}
    <SummaryLine label={type === '放射治疗' ? '放疗参数' : type === '手术治疗' ? '手术范围' : '方案参数'}>
      {details.join(' · ')}
    </SummaryLine>
    <SummaryLine label="禁忌与慎用">{plan.contra}</SummaryLine>
    <SummaryLine label="基线核对">{checkSummary('baseline')}</SummaryLine>
    <SummaryLine label="治疗期间监测">{checkSummary('monitor')}</SummaryLine>
    <SummaryLine label="安全资料">{safetyRef && <a href={safetyRef} target="_blank" rel="noopener noreferrer">核对安全资料 ↗</a>}</SummaryLine>
    <SummaryLine label="证据与出处">{(plan.evidence || sources.some(e => e.basis?.type)) && <>
      {plan.evidence && <div><strong>证据等级 {plan.evidence}</strong>{!sources.some(e => e.basis?.name) && <span>　出处待核对</span>}</div>}
      {editor.needsTemplateReview(plan) && <div className="template-review">当前方案与模板不同，请按实际方案复核等级和安全管理。</div>}
      <BasisSummary item={plan} />
    </>}</SummaryLine>
  </dl>;
}

export function FixedChecks({ plan, index, refresh }: PlanFieldsProps & { index: number }) {
  const targets = drugCheckTargets(plan);
  const [expanded, setExpanded] = useState(() => targets.some(([key]) =>
    plan.safetyCases?.[key]?.baseline || plan.safetyCases?.[key]?.monitor));
  function update(id: string, field: CheckField, value: string) {
    plan.safetyCases ??= {};
    plan.safetyCases[id] ??= { baseline: '', monitor: '' };
    plan.safetyCases[id][field] = value;
    refresh();
  }
  function fields(id: string, name?: string) {
    return <div className="fixed-detail-fields plan-checks" key={id} data-profile-key={id}>
      {name && <strong>{name}</strong>}
      <label>{name ? <span>基线补充</span> : '基线核对'}
        <textarea className="ta" rows={name ? 1 : 2} value={plan.safetyCases?.[id]?.baseline ?? ''}
          aria-label={name ? name + ' · 基线补充' : '基线核对'}
          placeholder={name ? '治疗前额外核对的项目' : '治疗开始前，方案通用的检查要求'}
          onChange={e => update(id, 'baseline', e.target.value)} /></label>
      <label>{name ? <span>监测补充</span> : '治疗期间监测'}
        <textarea className="ta" rows={name ? 1 : 2} value={plan.safetyCases?.[id]?.monitor ?? ''}
          aria-label={name ? name + ' · 监测补充' : '治疗期间监测'}
          placeholder={name ? '治疗期间额外监测的内容' : '治疗期间监测的项目、时点或频率'}
          onChange={e => update(id, 'monitor', e.target.value)} /></label>
    </div>;
  }
  return <>
    <div className="rx-sec">
      <Field label="禁忌与慎用"><input aria-label="禁忌与慎用" className="inp" value={plan.contra ?? ''}
        onChange={e => { plan.contra = e.target.value; refresh(); }} /></Field>
      {fields('plan')}
      {!!targets.length && <details className="drug-checks" open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
        <summary>按药物补充</summary>
        <div className="drug-check-head" aria-hidden="true"><span>药物</span><span>治疗前基线补充</span><span>治疗期间监测补充</span></div>
        {targets.map(([id, name]) => fields(id, name))}
      </details>}
    </div>
    <div className="rx-sec">
      <Field label="证据等级"><input aria-label="证据等级" list={'levels-' + plan.id} className="inp" value={plan.evidence ?? ''}
        onChange={e => { plan.evidence = e.currentTarget.value; refresh(); }} />
        <datalist id={'levels-' + plan.id}>{[...editor.RECOMMENDATION_GRADES, 'Ⅰ级', 'Ⅱ级', 'Ⅲ级', '专家共识'].map(v =>
          <option key={v} value={v} />)}</datalist>
        <div className="hint">更改方案或出处后，请按所引条款核对证据等级和指南原级别。</div>
      </Field>
      <BasisEditor prefix="pb" item={plan} index={index} />
    </div>
  </>;
}
