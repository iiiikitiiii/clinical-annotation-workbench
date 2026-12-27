import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { editor, state } from '../engine';
import { toggleSide } from '../Sidebar';
import { useUI } from '../store';
import type { PlanTemplate, Route, TreatmentLocation } from '../types';

type Source = { planId: string } | { template: PlanTemplate };
type Drop = { stage: HTMLElement; source: Source; name: string; branchKey?: string };
type Target = TreatmentLocation & { route: Route };
type Destination = { key: string; label: string; linked: boolean };

function destinations(route: Route, id: string, source: Source): Destination[] {
  const stage = route.rows.find(row => row.stage.id === id)?.stage;
  if (!stage || stage.decisionMode === '方向未定') return [];
  const pid = 'planId' in source ? source.planId : '';
  const choices: Destination[] = [];
  if (stage.decisionMode !== '条件分支') {
    choices.push({ key: '', label: '直接关联', linked: !!pid && !!route.planIds.get(id)?.has(pid) });
  }
  if (stage.decisionMode !== '方案明确') {
    for (const b of route.branches.get(id) ?? []) {
      choices.push({ key: b.key, label: (b.draft ? '正在编辑 · ' : '') + b.label, linked: b.ids.includes(pid) });
    }
  }
  return choices;
}

// 捕获指针，拖动期间只移动预览。通过真实阶段行命中落点，不使用文本或跨页面拖入的数据。
function trackDrag(event: ReactPointerEvent<HTMLButtonElement>, source: Source, name: string,
  onDrop: (drop: Drop) => void) {
  const button = event.currentTarget;
  const { pointerId, clientX: startX, clientY: startY } = event;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let x = startX, y = startY, frame = 0;
  let preview: HTMLDivElement | undefined;
  let target: HTMLElement | null = null;
  function updateTarget() {
    const hit = document.elementFromPoint(x, y);
    const row = hit?.closest<HTMLElement>('.pz-stage[data-stage-id]');
    const next = row ? hit?.closest<HTMLElement>('[data-plan-branch]') ?? row : null;
    if (target === next) return;
    target?.classList.remove('plan-drop-target');
    target = next;
    target?.classList.add('plan-drop-target');
    if (preview) {
      const hint = target?.dataset.planBranch ? '松开加入此分支' :
        target?.querySelector('[data-plan-branch]') ? '松开选择阶段或分支' : '';
      preview.textContent = hint ? name + ' · ' + hint : name;
    }
  }
  function position() {
    frame = 0;
    if (!preview) return;
    const delta = y < 54 ? -12 : y > innerHeight - 54 ? 12 : 0;
    const before = window.scrollY;
    if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
    preview.style.transform = 'translate3d(' + Math.max(6, Math.min(x + 12, innerWidth - preview.offsetWidth - 8)) +
      'px,' + Math.max(6, Math.min(y + 10, innerHeight - preview.offsetHeight - 8)) + 'px,0)';
    updateTarget();
    if (delta && before !== window.scrollY) frame = requestAnimationFrame(position);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    x = e.clientX;
    y = e.clientY;
    if (!preview) {
      if (Math.hypot(x - startX, y - startY) < 5) return;
      button.setPointerCapture(pointerId);
      preview = document.createElement('div');
      preview.className = 'plan-drag-preview';
      preview.textContent = name;
      preview.setAttribute('aria-hidden', 'true');
      document.body.appendChild(preview);
      document.body.classList.add('dragging-plan');
      button.classList.add('drag-origin');
      // 松开后浏览器仍可能派发 click，不能再触发一次建卡或跳转。
      button.dataset.dragging = 'true';
    }
    if (!frame) frame = requestAnimationFrame(position);
  }
  function stop() {
    controller.abort();
    cancelAnimationFrame(frame);
    if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
    target?.classList.remove('plan-drop-target');
    preview?.remove();
    document.body.classList.remove('dragging-plan');
    button.classList.remove('drag-origin');
  }
  function end(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    x = e.clientX;
    y = e.clientY;
    if (preview) updateTarget();
    const stage = target?.closest<HTMLElement>('.pz-stage[data-stage-id]');
    const branchKey = target?.dataset.planBranch;
    stop();
    if (stage) onDrop({ stage, source, name, branchKey });
  }
  window.addEventListener('pointermove', move, options);
  window.addEventListener('pointerup', end, options);
  window.addEventListener('pointercancel', stop, options);
  window.addEventListener('blur', stop, options);
  window.addEventListener('keydown', e => { if (e.key === 'Escape') stop(); }, options);
  button.addEventListener('lostpointercapture', stop, options);
  return stop;
}

interface EntryProps {
  targets: Target[];
  source: Source;
  name: string;
  meta: string;
  onDrop(drop: Drop): void;
}

function Entry({ targets, source, name, meta, onDrop }: EntryProps) {
  const stop = useRef<() => void>(undefined);
  useLayoutEffect(() => () => stop.current?.(), []);
  const plan = 'planId' in source;
  function start(e: ReactPointerEvent<HTMLButtonElement>) {
    // Esc 后可能隔很久才松开鼠标。等下次按下再允许指针点击，键盘操作始终可用。
    if (e.isPrimary && e.button === 0) delete e.currentTarget.dataset.dragging;
    if (!targets.length || !e.isPrimary || e.button !== 0 ||
      (e.pointerType === 'touch' && !(e.target as Element).closest('.plan-grip'))) return;
    stop.current = trackDrag(e, source, name, onDrop);
  }
  return <div className="plan-source" data-plan-source={plan ? source.planId : undefined}>
    <button className={'source-open' + (plan ? '' : ' tpl-item')} onPointerDown={start}
      data-template-scenario={plan ? undefined : source.template.scenario}
      title={plan ? '点击查看方案，或拖到阶段或分支' : '点击建卡，或拖到阶段或分支'}
      onClick={event => {
        if (event.detail && event.currentTarget.dataset.dragging) return;
        if (plan) editor.openPlanCard(source.planId);
        else editor.newPlanFromTemplate(source.template);
      }}>
      <span className="plan-grip" aria-hidden="true">⠿</span>
      <span className="source-caption">
        <b>{plan && <span className="rx-id">{source.planId} </span>}{name}</b>
        {meta && <small>{meta}</small>}
      </span>
    </button>
    <label className="source-add" title="选择要加入的阶段或分支">
      <span aria-hidden="true">＋</span>
      <select value="" aria-label={'将' + (plan ? source.planId : name) + '加入阶段或分支'} disabled={!targets.length}
        onChange={e => {
          const picked = e.currentTarget.selectedOptions[0]?.dataset;
          if (picked?.pid && picked.stage) editor.attachStagePlan(picked.pid, picked.stage, source, picked.branch);
        }}>
        <option value="" disabled>选择阶段或分支</option>
        {targets.map(({ pid, sid, route, number, label }) => {
          const choices = destinations(route, sid, source);
          const title = number + ' · ' + label, id = pid + '/' + sid;
          const stage = route.rows.find(row => row.stage.id === sid)!.stage;
          if (!choices.length) return <option key={id} disabled value={id}>
            {title}（{stage.decisionMode === '方向未定' ? '待评估' : '请先添加分支'}）
          </option>;
          const options = choices.map(({ key, label: result, linked }) =>
            <option key={id + key} value={key ? id + '/' + key : id}
              data-pid={pid} data-stage={sid} data-branch={key} disabled={linked}>
              {choices.length === 1 && !key ? title : result}{linked && '（已关联）'}
            </option>);
          return choices.length === 1 && !choices[0].key ? options : <optgroup key={id} label={title}>{options}</optgroup>;
        })}
      </select>
    </label>
  </div>;
}

// 收起的阶段不在拖动时自动展开。松手后才就地提供目标选择，选定前不创建方案。
function DropChoices({ drop, target, close }: { drop: Drop; target: Target; close(): void }) {
  const { route, pid, sid } = target;
  const box = useRef<HTMLDivElement>(null);
  const host = drop.stage.querySelector('[data-plan-picker-host]');
  useLayoutEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, { signal });
    window.addEventListener('pointerdown', e => { if (!box.current?.contains(e.target as Node)) close(); }, { signal });
    box.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: 'nearest' });
    return () => controller.abort();
  }, []);
  if (!host) return null;
  return createPortal(<div className="plan-drop-choices" role="group" aria-label="选择方案落点" ref={box}>
    <strong>将「{drop.name}」加到</strong>
    {destinations(route, sid, drop.source).map(d =>
      <button type="button" className="mini-btn" key={pid + '/' + sid + '/' + d.key} disabled={d.linked} onClick={() => {
        close();
        editor.attachStagePlan(pid, sid, drop.source, d.key);
      }}>{d.label}{d.linked && '（已关联）'}</button>)}
    <button type="button" className="mini-btn" onClick={close}>取消</button>
  </div>, host);
}

export function PlanSidebar() {
  const revision = useUI(s => s.revision);
  useUI(s => s.planVersion);
  const [pending, setPending] = useState<(Drop & { revision: number }) | null>(null);
  const [text, setText] = useState('');
  const selected = useUI(s => s.templateGroup);
  const query = text.trim().toLowerCase();
  const matches = (terms: string[]) => terms.join(' ').toLowerCase().includes(query);
  const routes = new Map(state.paths.map(p => [p.id, editor.stageRouteHeadings(p)]));
  const targets: Target[] = [...editor.treatmentLocations().values()].map(t => ({ ...t, route: routes.get(t.pid)! }));
  function placement(id: string) {
    const names = targets.filter(t => t.route.planIds.get(t.sid)?.has(id)).map(t => t.label);
    if (names.length) return names.join('、');
    return targets.some(t => t.route.branches.get(t.sid)?.some(b => b.draft && b.ids.includes(id))) ? '分支草稿' : '待关联';
  }
  function dropTarget(drop: Drop) {
    const { routePath, stageId } = drop.stage.dataset;
    return targets.find(t => t.sid === stageId && t.pid === routePath);
  }
  function onDrop(drop: Drop) {
    const item = dropTarget(drop);
    if (!item) return;
    if (!drop.branchKey && destinations(item.route, item.sid, drop.source).some(d => d.key)) {
      setPending({ ...drop, revision });
    } else editor.attachStagePlan(item.pid, item.sid, drop.source, drop.branchKey);
  }
  const pendingTarget = pending && pending.revision === revision ? dropTarget(pending) : undefined;
  const target = { targets, onDrop };
  const { templates } = editor.cfg();
  const groups = [...new Set(templates.map(t => t.scenario))];
  const defaultScene = state.scenario;
  const group = selected || (groups.includes(defaultScene) ? defaultScene : '全部');
  const plans = state.plans.filter(p => matches([p.id, p.text, p.plan_type, ...p.drugs.map(d => d['药物名称'])]));
  const visible = templates.filter(t => (query || group === '全部' || group === t.scenario) &&
    matches([t.name, t.scenario, t.context || '', t.type, ...(t.drugs ?? []).map(d => d['药物名称'])]));
  return <aside className="left-stack plan-sidebar" id="leftStack" aria-label="方案清单">
    {pending && pendingTarget &&
      <DropChoices drop={pending} target={pendingTarget} close={() => setPending(null)} />}
    <div className="panel left">
      <h3>方案清单<button className="mini-btn" onClick={() => {
        toggleSide('left'); document.getElementById('leftToggle')?.focus();
      }}>收起</button></h3>
      <div className="body source-tools">
        <input className="search" type="search" aria-label="搜索方案或模板" placeholder="搜索编号、方案或药名" value={text}
          onChange={e => setText(e.currentTarget.value)} />
        <div className="hint">{targets.length ? '拖到阶段或分支，也可点 ＋ 选择' : '先添加治疗阶段，再关联方案'}</div>
      </div>
      <div className="source-section-title">已建方案 <span>{plans.length}</span></div>
      <div className="source-list source-plans">
        {plans.map(p => <Entry {...target} key={p.id} source={{ planId: p.id }} name={editor.stagePlanName(p.id, p)}
          meta={placement(p.id)} />)}
        {!plans.length && <div className="hint">{query ? '没有匹配的方案' : '暂无方案，拖入模板即可建卡'}</div>}
      </div>
      <div className="source-section-title">预置模板 <span>{visible.length}</span></div>
      {!!groups.length && <div className="tpl-groups" role="group" aria-label={state.cancer + '模板分类'}>
        {['全部', ...groups].map(g => <button key={g} data-template-group={g} aria-pressed={query ? g === '全部' : group === g}
          onClick={() => { setText(''); useUI.setState({ templateGroup: g }); }}>{g}</button>)}
      </div>}
      <div className="source-list source-templates">
        {visible.map(t => <Entry {...target} key={t.name} source={{ template: t }} name={t.name}
          meta={t.context || t.detail?.['手术部位及切除范围'] || t.detail?.['放疗部位及靶区'] || t.type} />)}
        {!visible.length && <div className="hint">{state.cancer ? '没有匹配的模板' : '请先在首页选择癌种'}</div>}
      </div>
    </div>
  </aside>;
}
