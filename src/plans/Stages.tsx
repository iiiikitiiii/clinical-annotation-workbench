import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { editor, state } from '../engine';
import { selectScenario, useUI } from '../store';
import type { Route } from '../types';

// 仅阶段列表内部由原生编辑器持有。销毁序号输入监听后再替换列表，避免重复注册或丢失草稿。
function StageList({ routes, children }: { routes: Map<string, Route>; children?: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = host.current!;
    container.innerHTML = editor.treatmentEditorHTML(routes);
    editor.mountStages(container);
    // 编辑表单只挂载在当前引用下，阶段编辑器重绘时按稳定编号重新定位。
    const view = editor.currentPlanView();
    const use = view?.inList ? undefined : view?.use;
    const target = use && Array.from(container.querySelectorAll<HTMLElement>('[data-inline-plan]'))
      .find(el => el.dataset.useStage === use.stage.id && el.dataset.inlinePlan === use.key &&
        el.closest<HTMLElement>('[data-route-path]')?.dataset.routePath === use.path.id);
    setSlot(target ?? null);
    const refresh = useUI.getState().refreshPlans;
    const rename = (event: Event) => {
      if ((event.target as Element).matches('.pz-stage-name')) refresh();
    };
    // 序号由阶段列表在失焦时统一提交并刷新，避免数字键入过程中提前重绘。
    const changed = (event: Event) => {
      if (!(event.target as Element).matches('[data-stage-order]')) refresh();
    };
    container.addEventListener('change', changed);
    container.addEventListener('input', rename);
    return () => {
      container.removeEventListener('change', changed);
      container.removeEventListener('input', rename);
      editor.unmountStages();
    };
  }, [routes]);
  return <>
    <div className="pz-editor" role="region" aria-label="治疗阶段" ref={host} />
    {slot && children && createPortal(children, slot)}
  </>;
}

export function Stages({ routes, children }: {
  routes: Map<string, Route>; children?: ReactNode;
}) {
  const { cancer, scenario } = state;
  const expanded = editor.uiOpen.pathZone ?? true;
  const scenes = editor.cfg().scenarios;
  // 同一标题控制整个治疗区。折叠时保留各阶段的 DOM、焦点以外的输入状态和未保存的分支。
  return <section className="pz" aria-labelledby="treatment-title">
    <div className="pz-sum">
      <h3 id="treatment-title">
        <button type="button" aria-expanded={expanded} aria-controls="treatment-content" onClick={() => {
          editor.uiOpen.pathZone = !expanded;
          useUI.getState().refreshPlans();
        }}>针对肿瘤的治疗方案</button>
      </h3>
      {cancer ? <label className="scene-settings">病例场景
        <select className="sel" aria-label="病例治疗场景" value={scenario || ''}
          title="选择场景生成治疗阶段，已有标注将保留" onChange={e => {
            editor.uiOpen.pathZone = true;
            selectScenario(e.target.value);
          }}>
          <option value="" disabled>选择场景</option>
          {scenario && !scenes.includes(scenario) && <option disabled value={scenario}>{scenario}</option>}
          {scenes.map(value => <option key={value}>{value}</option>)}
        </select>
      </label> : <span className="hint">在首页选择癌种后可使用场景和模板</span>}
    </div>
    <div className="pz-bd" id="treatment-content" hidden={!expanded}>
      <StageList routes={routes}>{children}</StageList>
    </div>
  </section>;
}
