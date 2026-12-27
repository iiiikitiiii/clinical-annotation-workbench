// 网络条件输入期间只刷新当前标题。阶段先后由序号决定。
function syncStageRowOrder(lane,path,route){
  for(const {stage} of route.rows){
    const row=document.getElementById(stageRowId(path.id,stage.id));
    if(!row||!lane.contains(row))continue;
    const head=row.querySelector('[data-stage-heading]');
    if(head.innerHTML!==route.headings.get(stage.id))head.innerHTML=route.headings.get(stage.id);
  }
}
let disposeStageOrder=null;
function bindStageOrder(lane){
  if(disposeStageOrder)disposeStageOrder();
  const undo=lane.previousElementSibling.querySelector('[data-undo-stage]');
  const controller=new AbortController(),options={signal:controller.signal};
  // 只在确认完整数字后排序，输入多位数时保持当前位置。Esc 放弃本次编辑。
  lane.addEventListener('keydown',e=>{
    if(!e.target.matches('[data-stage-order]')||e.isComposing)return;
    if(e.key!=='Enter'&&e.key!=='Escape')return;
    e.preventDefault();
    if(e.key==='Escape')e.target.value=e.target.defaultValue;
    e.target.blur();
  },options);
  lane.addEventListener('focusout',e=>{
    const input=e.target;
    if(!input.matches('[data-stage-order]')||input.value===input.defaultValue)return;
    const id=input.dataset.stageOrder;
    if(!changeTreatmentOrder(id,input.value)){
      input.value=input.defaultValue;
      return;
    }
    input.defaultValue=input.value=String(Number(input.value));
    // 只有改号行可能换位。保留其他行的焦点、展开状态和挂载在行内的方案表单。
    const phases=treatmentStages();
    const next=phases[phases.findIndex(g=>g.id===id)+1];
    const row=input.closest('[data-phase-id]');
    const anchor=lane.querySelector(next?'[data-phase-id="'+next.id+'"]':'.pz-stage-add');
    if(row.nextElementSibling!==anchor)lane.insertBefore(row,anchor);
    undo.hidden=!canUndoTreatmentOrder();
    for(const path of state.paths)syncStageRowOrder(lane,path,stageRouteHeadings(path));
    refreshPlanBranchViews();
  },options);
  undo.addEventListener('click',undoTreatmentOrder,options);
  disposeStageOrder=()=>{controller.abort();disposeStageOrder=null;};
}
