import { useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { editor, state } from '../engine';
import { navigate, useUI } from '../store';
import type { Path, Placement, Plan, PlanUse } from '../types';
import { Evidence } from './Evidence';
import { ExistingIssues } from './ExistingIssues';
import { Classification, Field, FixedChecks, FixedSummary, PatientChoices, SpecificFields } from './PlanFields';
import { Safety } from './Safety';
import { Stages } from './Stages';


// 本例使用信息属于一个具体位置。共享属性仍编辑原方案，不能把一个分支的修改写进另一个分支。
function PlanCard({ plan, use, places, locations, inList }: {
  plan: Plan; use?: PlanUse; places: PlanUse[]; locations: Placement[]; inList: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [, refresh] = useReducer(n => n + 1, 0);
  const { id } = plan;
  const editKey = 'attributes-' + id;
  const patientKey = ['patient', id, use?.path.id, use?.stage.id, use?.key].join('-');
  const editing = Boolean(editor.uiOpen[editKey]);
  const local = editor.planForUse(plan, use);
  const inherited = use?.stage.basedOn ?? [];
  const taskPositions = editor.treatmentLocations();
  const position = (p: PlanUse) => taskPositions.get(p.path.id + '/' + p.stage.id)!;
  const current = locations.find(l => l.stage === use?.stage);
  const upstream = current?.conditions.filter(c => c.source === '进入阶段') ?? [];
  const scene = use && editor.stageScenario(use.path, use.stage);
  const ownScene = use?.owner.planUses?.[id]?.scenario;
  const defaultScene = scene || plan.scenario;
  function saveLocal() {
    if (use) {
      editor.updatePlanUse(plan, use, local);
      // 方案也可在下方列表中编辑。只有对应阶段、对应结果的推荐等级应同步变化。
      const stage = document.getElementById('stage-' + use.path.id + '-' + use.stage.id);
      stage?.querySelectorAll<HTMLElement>('[data-use-id]').forEach(button => {
        if (button.dataset.useId !== id || button.dataset.useKey !== use.key) return;
        const summary = button.querySelector('[data-use-tier]');
        if (summary) summary.textContent = local.tier ?? '';
      });
    }
    refresh();
  }
  function toggleAttributes() {
    editor.uiOpen[editKey] = !editing;
    refresh();
    useUI.getState().refreshPlans();
  }
  function remove() {
    if (places.length && !confirm('删除方案 ' + id + ' 并解除所有阶段与分支的引用？如只需移除一处，请使用对应方案名旁的 ×。')) return;
    editor.delP(state.plans.indexOf(plan));
  }
  return <div className="rx-card inline-editor" ref={row} id={'card-' + id}>
    <div className="rx-hd">
      <b>{id} · {plan.text || '未命名方案'}</b>
      <span className="pz-stage-meta">{editor.planSummaryMeta(local, plan)}</span>
      {!use && <span className="hint">待关联 · 可从左侧清单拖入阶段或分支</span>}
      <button type="button" className="mini-btn" data-close-plan="" onClick={() => editor.closePlanView()}>收起方案</button>
    </div>
    {use && <div className="use-context">
      <span>本次使用</span>
      {places.length === 1 && <strong>{position(use).label}</strong>}
      {places.length > 1 && <select className="sel" aria-label="切换方案引用位置" value={places.indexOf(use)}
        onChange={e => {
          const other = places[Number(e.target.value)];
          editor.openPlanCard(id, false, other.path.id, other.stage.id, other.key, inList);
        }}>
        {places.map((p, i) => <option value={i} key={i}>{[position(p).number + ' · ' + position(p).label, p.label].filter(Boolean).join(' › ')}</option>)}
      </select>}
    </div>}
    {use && (use.key || upstream.length > 0) && <dl className="fixed-summary case-conditions">
      <div><dt>所属分支</dt><dd>
        {upstream.map((c, i) => <div key={i}>{c.source} · {c.result}</div>)}
        {use.key && <div>{use.label}{use.draft && '（待保存）'}</div>}
      </dd></div>
    </dl>}
    <details className="patient-fields" open={editor.uiOpen[patientKey] ?? Boolean(use && !editing)}
      onToggle={e => { editor.uiOpen[patientKey] = e.currentTarget.open; }}>
      <summary>本例补充 <span>{use ? '仅用于此处的推荐、依据与调整' : '未关联阶段，后续引用时沿用'}</span></summary>
      <div className="rx-sec use-choices">
        {use && <Field label="本次治疗场景">
          <select className="sel" aria-label="本次治疗场景" aria-describedby={'scene-help-' + id} value={ownScene ?? ''}
            onChange={e => { local.scenario = e.target.value || defaultScene; saveLocal(); }}>
            <option value="">{scene ? '跟随阶段' : plan.scenario ? '跟随方案' : '未设置'}{defaultScene && ' · ' + defaultScene}</option>
            {[...new Set([...editor.cardSceneOptions(plan), ownScene])].filter(v => v && (v !== defaultScene || v === ownScene))
              .map(v => <option key={v}>{v}</option>)}
          </select>
          <small className="scene-help" id={'scene-help-' + id}>改选只影响这一次使用。</small>
        </Field>}
        <PatientChoices plan={local} refresh={saveLocal} />
        <Field label="个体化调整">
          <input className="inp" aria-label="个体化调整" value={local.adjustment ?? ''} placeholder="选填，如本次剂量或周期的调整"
            onChange={e => { local.adjustment = e.target.value; saveLocal(); }} />
        </Field>
      </div>
      <div className="rx-sec"><div className="st">证据与推理</div>
        {!!inherited.length && <div className="use-evidence">沿用阶段依据
          {inherited.map(ref => {
            const j = state.judgments.find(v => v.id === ref);
            return <button className="mini-btn" key={ref} disabled={!j} onClick={() => navigate(2, ref)}>
              {ref} · {j && editor.clinicalText(j) || '待核对'} ↗</button>;
          })}
        </div>}
        <Evidence plan={local} refresh={saveLocal} inherited={inherited} />
      </div>
      <div className="rx-sec"><div className="st">个体安全管理</div>
        <Safety plan={local} refresh={saveLocal} />
        {use && !use.draft && <Restrictions path={use.path} plan={plan} />}
      </div>
    </details>
    <div className="rx-hd">
      <b>方案固定属性</b>
      {places.length > 1 && <span>修改将同步到 {places.length} 处引用</span>}
      <button className="mini-btn attribute-toggle" aria-expanded={editing} aria-controls={'properties-' + id}
        onClick={toggleAttributes}>{editing ? '完成修改' : '修改属性'}</button>
      <button className="mini-btn danger" onClick={remove}>删除方案</button>
    </div>
    <div id={'properties-' + id}>
      {!editing ? <FixedSummary plan={plan} /> : <div className="attribute-editor">
        <div className="rx-hd">
          <label className="rx-name">方案名称 <input className="rx-name-inp" value={plan.text ?? ''} placeholder="方案名称"
            onChange={e => { editor.setPathPlanName(plan, e.target.value); useUI.getState().refreshPlans(); }} onBlur={() => editor.netRefresh()} /></label>
          <select className="rx-chip rx-scene-edit" aria-label={id + ' 固定场景'} title="方案的通用场景"
            value={plan.scenario ?? ''} onChange={e => { plan.scenario = e.target.value; refresh(); }}>
            <option value="" disabled>未选场景</option>
            {editor.cardSceneOptions(plan).map(v => <option key={v}>{v}</option>)}
          </select>
        </div>
        <div className="rx-sec"><Classification plan={plan} refresh={() => { refresh(); useUI.getState().refreshPlans(); }} /></div>
        {plan.plan_type && <SpecificFields plan={plan} refresh={refresh} />}
        <FixedChecks plan={plan} index={state.plans.indexOf(plan)} refresh={refresh} />
        <div className="attribute-end"><button className="mini-btn" onClick={() => {
          toggleAttributes();
          row.current?.querySelector<HTMLButtonElement>('.attribute-toggle')?.focus();
        }}>完成修改</button></div>
      </div>}
    </div>
  </div>;
}

function Restrictions({ path, plan }: { path: Path; plan: Plan }) {
  const [other, setOther] = useState('');
  const [expanded, setExpanded] = useState<boolean>();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const ids = new Set(state.paths.flatMap(p => [...editor.pathPlanIds(p)]));
  const choices = state.plans.filter(p => p.id !== plan.id && ids.has(p.id));
  if (!choices.length) return null;
  const rows = state.paths.flatMap(owner => owner.relations
    .filter(r => r.type === 'contraindicated')
    .filter(r => [r.from, r.to].includes(plan.id))
    .map(r => ({ ...r, pid: owner.id })));
  return <details className="use-restrictions" open={expanded ?? rows.length > 0} onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>禁止联用{rows.length ? '（' + rows.length + '）' : '（选填）'}</summary>
    <p className="hint">适用于本病例治疗计划中的方案，可跨阶段或分支。仅记录有明确依据的联用禁忌。</p>
    {rows.map(r => {
      const id = r.from === plan.id ? r.to : r.from;
      return <div className="restriction-row" key={r.pid + '/' + r.id}>
        <b>{id} · {state.plans.find(p => p.id === id)?.text}</b>
        <span>{[r.param, r.note].filter(Boolean).join(' · ')}</span>
        <button className="mini-btn danger" onClick={() => editor.relDel(r.pid, r.id)}>移除禁忌</button>
      </div>;
    })}
    <div className="restriction-row">
      <select aria-label="禁止联用的方案" className="sel" value={other} onChange={e => { setOther(e.target.value); setError(''); }}>
        <option value="">选择另一方案</option>
        {choices.map(p => <option key={p.id} value={p.id}>{p.id} · {p.text}</option>)}
      </select>
      <input className="inp" aria-label="禁忌依据" placeholder="禁忌原因或出处" value={reason} onChange={e => setReason(e.target.value)} />
      <button className="mini-btn" disabled={!other} onClick={() => setError(editor.addRestriction(path, plan.id, other, reason))}>添加禁忌</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </details>;
}

function routesById() {
  return new Map(state.paths.map(path => [path.id, editor.stageRouteHeadings(path)]));
}

// 同一方案只占一行，多个位置分别可点。按首次使用排序，列表本身不持有标注副本。
function PlanList({ index, view, children }: {
  index: Map<string, PlanUse[]>; view: ReturnType<typeof editor.currentPlanView>; children: ReactNode;
}) {
  const positions = editor.treatmentLocations();
  const plans = new Map(state.plans.map(plan => [plan.id, plan]));
  const pending = state.plans.filter(plan => !index.has(plan.id));
  const ordered = [...index.keys()].filter(id => plans.has(id)).map(id => plans.get(id)!).concat(pending);
  return <section className="plan-list" aria-labelledby="plan-list-title">
    <div className="care-header">
      <h3 id="plan-list-title">方案列表</h3>
      <span className="care-count">共 {ordered.length} 个{pending.length > 0 && ' · ' + pending.length + ' 个待关联'}</span>
    </div>
    {!ordered.length ? <p className="plan-list-empty">暂无方案。展开上方治疗阶段新建或关联方案，也可以从左侧选择模板。</p> :
      <ul>{ordered.map(plan => {
        const { id } = plan;
        const uses = index.get(id) ?? [];
        const active = view?.plan === plan;
        const open = active && view.inList;
        // 从某条分支转到列表时继续编辑原位置，避免把调整误记到同一方案的第一处引用。
        const selected = active ? view.use : uses[0];
        return <li data-listed-plan={id} key={id}>
          <div className="plan-list-row">
            <button type="button" className="plan-list-toggle" id={'plan-toggle-' + id}
              aria-expanded={open} aria-controls={open ? 'card-' + id : undefined}
              onClick={() => open ? editor.closePlanView() :
                editor.openPlanCard(id, false, selected?.path.id, selected?.stage.id, selected?.key, true)}>
              <span className="rx-id">{id}</span>
              <strong>{plan.text?.trim() || '未命名方案'}</strong>
            </button>
            <span className="plan-list-type">{plan.plan_type || '待分类'}</span>
            <div className="plan-list-places">
              {!uses.length && <span className="plan-list-pending">待关联</span>}
              {uses.map(use => {
                const position = positions.get(use.path.id + '/' + use.stage.id)!;
                const where = position.number + ' · ' + position.label;
                return <button type="button" key={use.path.id + '/' + use.stage.id + '/' + use.key}
                  title="在治疗阶段中查看这处方案" onClick={() => editor.openPlanCard(id, false, use.path.id, use.stage.id, use.key)}>
                  <span>{where} <span aria-hidden="true">↗</span></span>
                  {use.label && <small>{use.label}{use.draft && '（分支草稿）'}</small>}
                </button>;
              })}
            </div>
          </div>
          {open && children}
        </li>;
      })}</ul>}
  </section>;
}

export function Plans() {
  const revision = useUI(s => s.revision);
  const version = useUI(s => s.planVersion);
  const routes = useMemo(routesById, [revision]);
  const locations = useMemo(() => editor.planLocationsById(version ? routesById() : routes), [routes, version]);
  const index = editor.planUsesById();
  const view = editor.currentPlanView(index);
  const card = view && <PlanCard key={[view.plan.id, view.use?.path.id, view.use?.stage.id, view.use?.key].join('/')}
    {...view} locations={locations.get(view.plan.id) ?? []} />;
  return <div className="rx-page">
    <ExistingIssues />
    <Stages routes={routes}>{!view?.inList && card}</Stages>
    <PlanList index={index} view={view}>{card}</PlanList>
  </div>;
}
