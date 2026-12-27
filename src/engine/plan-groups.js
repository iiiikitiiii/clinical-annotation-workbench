// 新的分组限定在同一个阶段的直接方案或同一条分支下。编辑器的行号只用来定位当前界面。
// 旧网络的边允许重排，第一次保存关系时才为这条边分配固定编号。
function groupLocation(use){
  const scope={stage_id:use.stage.id};
  if(!use.key)return scope;
  const [kind,source,result]=use.key.split(':');
  if(kind==='gap')return {...scope,missing_id:source,outcome_id:result};
  return {...scope,node_id:source,edge_id:use.owner.planEdgeId};
}
function groupOwner(path,rel){
  const stage=path.stages.find(s=>s.id===rel.stage_id);
  return stage&&stageUses(path,stage,true).find(u=>sameDecision(groupLocation(u),rel));
}
function pathPlanIds(path){
  return new Set([...stagePlanIds(path).values()].flatMap(set=>[...set]));
}
function treatmentPlanIds(){
  return new Set(state.paths.flatMap(p=>[...pathPlanIds(p)]));
}
function removeDetachedRelations(pid){
  const path=state.paths.find(p=>p.id===pid);
  if(!path)return 0;
  cleanPlanUses(path);
  const all=treatmentPlanIds();
  // 禁止联用作用于整份病例。解除最后一处引用时，关系的原存储位置可能在其他历史路径。
  let crossRemoved=0;
  for(const p of state.paths){
    if(p===path||!p.relations?.some(r=>r.safety))continue;
    const before=p.relations;
    const next=before.filter(r=>!r.safety||planMembers(r).every(id=>all.has(id)));
    if(before.length!==next.length){
      relationIdSeq.set(p.id,Math.max(relationIdSeq.get(p.id)||0,maxNumericId(before,/^RL([0-9]+)$/)));
      crossRemoved+=before.length-next.length;
      p.relations=next;
    }
  }
  const kept=(path.relations||[]).filter(r=>{
    if(r.safety)return planMembers(r).every(id=>all.has(id));
    const scope=groupOwner(path,r);
    return scope&&planMembers(r).every(id=>scope.ids.includes(id));
  });
  const removed=(path.relations?.length||0)-kept.length;
  if(removed){
    relationIdSeq.set(pid,Math.max(relationIdSeq.get(pid)||0,maxNumericId(path.relations,/^RL([0-9]+)$/)));
    path.relations=kept;
  }
  if(relEditorState?.pid===pid){
    const {rid,sid,key}=relEditorState;
    const stage=gapStage(pid,sid);
    const use=stage&&scopeFor(path,stage,key);
    if((rid&&!kept.some(r=>r.id===rid))||!use||use.ids.length<2)resetDraftRel();
    else if(use)draftRel.plan_ids=draftRel.plan_ids.filter(id=>use.ids.includes(id));
  }
  return removed+crossRemoved;
}
function notifyDetachedRelations(count,message=''){
  if(count)toast((message?message+'，':'')+'已移除 '+count+' 条失去引用的方案关系');
  else if(message)toast(message);
}
let draftRel,draftRelError='',relEditorState=null;
function resetDraftRel(){
  draftRel={type:DEFAULT_PLAN_REL_TYPE,plan_ids:[],param:'',note:''};
  draftRelError='';
  relEditorState=null;
}
resetDraftRel();
function groupDraftChanged(){
  return Boolean(relEditorState&&JSON.stringify(draftRel)!==relEditorState.initial);
}
// 只拦截会丢失尚未提交内容的操作。移动任务和展开方案都可保留原来的表单。
function canStartDecisionEdit(){
  if(groupDraftChanged()){toast('请先保存或取消正在编辑的方案关系');return false;}
  if(hasBranchDraftChanges()){toast('请先保存或取消正在编辑的分支');return false;}
  return true;
}
function openStagePlanRelation(pid,sid,key='',rid=''){
  const path=state.paths.find(p=>p.id===pid),stage=gapStage(pid,sid);
  if(!path||!stage)return;
  const use=scopeFor(path,stage,key);
  const prior=rid&&path.relations.find(r=>r.id===rid);
  if(!use||use.ids.length<2||rid&&(!prior||!sameDecision(prior,groupLocation(use))))return;
  if(!canStartDecisionEdit())return;
  activeGapBranch=null;clearBranchEditState();
  const selected=prior?[...planMembers(prior)]:(use.ids.length===2?[...use.ids]:[]);
  draftRel={type:prior?prior.type:DEFAULT_PLAN_REL_TYPE,plan_ids:selected,param:prior?.param||'',note:prior?.note||''};
  draftRelError='';
  relEditorState={mode:prior?'edit':'new',pid,sid,key,rid,initial:JSON.stringify(draftRel)};
  state.activePath=pid;uiOpen.pathZone=true;pinPathStage(pid,sid);
  render();
  const form=document.querySelector('[data-rel-form]');
  form?.querySelector('.pz-rel-choice.on')?.focus({preventScroll:true});
  form?.scrollIntoView({block:'nearest'});
}
function cancelStagePlanRelation(){
  resetDraftRel();render();
}
function setStageRelDraft(key,value){
  draftRel[key]=value;
  draftRelError='';
  if(key==='type'){
    render();document.querySelector('[data-rel-form] .pz-rel-choice.on')?.focus({preventScroll:true});
  }else{
    const errEl=document.querySelector('[data-rel-error]');
    if(errEl)errEl.textContent='';
  }
}
function changeGroupMember(id,delta=0){
  const ids=draftRel.plan_ids,i=ids.indexOf(id);
  if(delta){
    if(i<0||i+delta<0||i+delta>=ids.length)return;
    [ids[i],ids[i+delta]]=[ids[i+delta],ids[i]];
  }else if(i<0)ids.push(id);else ids.splice(i,1);
  draftRelError='';
  render();
  document.querySelector('[data-rel-form] input[value="'+id+'"]')?.focus({preventScroll:true});
}
function saveStagePlanRelation(pid){
  const path=state.paths.find(p=>p.id===pid);
  if(!path||relEditorState?.pid!==pid)return;
  const {sid,key,rid}=relEditorState,stage=gapStage(pid,sid);
  const use=stage&&scopeFor(path,stage,key);
  const ids=planMembers(draftRel);
  const error=message=>{
    draftRelError=message;
    const el=document.querySelector('[data-rel-error]');
    if(el)el.textContent=message;
    toast(message);
  };
  if(!use||ids.length<2||new Set(ids).size!==ids.length||ids.some(id=>!use.ids.includes(id))){
    error('请在同一项决策或同一分支中选择至少两个不同的方案。');return;
  }
  if(!['alternative','concurrent','sequential'].includes(draftRel.type)){error('请选择有效的方案关系');return;}
  const location=groupLocation(use);
  const candidate={...location,type:draftRel.type,plan_ids:[...ids],param:draftRel.param.trim(),note:draftRel.note.trim()};
  const restrictions=state.paths.filter(p=>p!==path).flatMap(p=>p.relations.filter(r=>r.type==='contraindicated'));
  const conflict=groupConflict(path.relations,candidate,rid)||groupConflict(restrictions,candidate);
  if(conflict){error(conflict);return;}
  const existing=rid&&path.relations.find(r=>r.id===rid);
  if(rid&&!existing){error('分组已不存在，请取消后重试。');return;}
  const id=rid||relNextId(path);
  if(location.node_id&&!location.edge_id)candidate.edge_id=use.owner.planEdgeId=id;
  if(existing)Object.assign(existing,candidate);
  else path.relations.push({id,...candidate});
  resetDraftRel();render();toast('已保存方案关系');
}
function relDel(pid,rid){
  const p=state.paths.find(x=>x.id===pid);if(!p)return;
  relationIdSeq.set(pid,Math.max(relationIdSeq.get(pid)||0,maxNumericId(p.relations,/^RL([0-9]+)$/)));
  p.relations=p.relations.filter(x=>x.id!==rid);
  if(relEditorState?.pid===pid&&relEditorState.rid===rid)resetDraftRel();
  render();
}
// 安全性约束单独记录，可以跨分支。只禁止同时使用，不把不同去向当成禁忌。
function addRestriction(path,from,to,reason){
  const options=treatmentPlanIds();
  if(!options.has(from)||!options.has(to)||from===to)return '请选择本病例治疗计划中的另一张方案卡。';
  const row={from,to,type:'contraindicated',safety:true,param:reason.trim(),note:''};
  const error=groupConflict(state.paths.flatMap(p=>p.relations),row);
  if(error)return error;
  if(state.paths.length>1)state.treatmentStages??=initialTreatmentStages(state.paths);
  path.relations.push({id:relNextId(path),...row});
  render();
  return '';
}
function stagePlanRelationFormHTML(p,use){
  const meta=planRelationMeta(draftRel.type);
  const ids=planMembers(draftRel),editing=relEditorState.mode==='edit';
  const typeBtns=PATH_REL_KEYS.filter(k=>k!=='contraindicated').map(k=>{
    const item=PATH_REL_TYPES[k],active=draftRel.type===k;
    return `<button type="button" class="pz-rel-choice${active?' on':''}" aria-pressed="${active}" onclick="setStageRelDraft('type','${k}')">${esc(item.short)}</button>`;
  }).join('');
  const label=id=>esc(id+' · '+stagePlanName(id,state.plans.find(p=>p.id===id)));
  const choices=use.ids.map(id=>`<label><input type="checkbox" value="${id}" ${ids.includes(id)?'checked':''}
    onchange="changeGroupMember(this.value)">${label(id)}</label>`).join('');
  const sequence=draftRel.type==='sequential'?ids.map((id,i)=>`<div class="group-step"><span>${i+1}. ${label(id)}</span>
    <button class="mini-btn" type="button" aria-label="前移 ${id}" onclick="changeGroupMember('${id}',-1)" ${i?'':'disabled'}>↑</button>
    <button class="mini-btn" type="button" aria-label="后移 ${id}" onclick="changeGroupMember('${id}',1)" ${i+1<ids.length?'':'disabled'}>↓</button></div>`).join(''):'';
  return `<section class="pz-rel-form" data-rel-form aria-label="${editing?'编辑方案关系':'添加方案关系'}">
    <div class="pz-rel-choices" role="group" aria-label="选择关系类型">${typeBtns}</div>
    <div class="pz-rel-desc">${esc(meta.desc)}</div>
    <div class="group-members" role="group" aria-label="选择同组方案">${choices}</div>${sequence}
    <div class="pz-rel-meta">
      <input class="inp pz-rel-param" aria-label="${esc(meta.param)}" value="${esc(draftRel.param)}" placeholder="${esc(meta.param)}" oninput="setStageRelDraft('param',this.value)">
      <input class="inp" aria-label="补充备注或依据" value="${esc(draftRel.note)}" placeholder="补充备注 / 指南出处（选填）" oninput="setStageRelDraft('note',this.value)">
    </div>
    <div class="pz-rel-error" role="alert" data-rel-error>${esc(draftRelError)}</div>
    <div class="pz-rel-actions">
      <button type="button" class="mini-btn primary" onclick="saveStagePlanRelation('${p.id}')">${editing?'保存修改':'保存关系'}</button>
      <button type="button" class="mini-btn" onclick="cancelStagePlanRelation()">取消</button>
    </div>
  </section>`;
}
function groupRowHTML(path,r,use){
  const meta=planRelationMeta(r.type);
  const button=id=>{
    const plan=state.plans.find(p=>p.id===id);
    const args=`,false,'${path.id}','${use.stage.id}','${use.key}'`;
    return plan?`<button type="button" class="pz-rel-planlink" onclick="openPlanCard('${id}'${args})">${esc(id)} <span data-stage-plan-name="${id}">${esc(stagePlanName(id,plan))}</span></button>`:esc(id);
  };
  const extra=[r.param?.trim(),r.note?.trim()].filter(Boolean).join(' · ');
  return `<div class="stage-rel-row" data-group="${esc(r.id)}">
    <span class="pz-rel-badge" style="background:${meta.soft};color:${meta.color}">${esc(meta.short)}</span>
    <span class="pz-rel-body">${planMembers(r).map(button).join(' '+meta.sym+' ')}${extra?`<span class="pz-rel-extra"> · ${esc(extra)}</span>`:''}</span>
    <span class="pz-rel-row-btns"><button type="button" class="mini-btn" onclick="openStagePlanRelation('${path.id}','${use.stage.id}','${use.key}','${r.id}')">编辑</button>
      <button type="button" class="mini-btn danger" aria-label="删除方案关系 ${r.id}" onclick="relDel('${path.id}','${r.id}')">×</button></span>
    </div>`;
}
function stagePlanRelationsHTML(path,stage,key=''){
  const use=scopeFor(path,stage,key);
  if(!use||use.ids.length<2)return '';
  const scope=groupLocation(use);
  const relations=(path.relations||[]).filter(r=>sameDecision(r,scope));
  const here=relEditorState?.pid===path.id&&relEditorState.sid===stage.id&&relEditorState.key===key;
  const rows=relations.filter(r=>!here||r.id!==relEditorState.rid).map(r=>groupRowHTML(path,r,use)).join('');
  const enabled=stage.decisionMode!=='方向未定'&&(!stage.decisionMode||(key?'条件分支':'方案明确')===stage.decisionMode);
  if(!enabled&&!rows&&!here)return '';
  return `<section class="stage-rel-list" data-stage-plan-rels aria-label="${key?'本分支方案关系':'本阶段方案关系'}">
    ${key.startsWith('node:')?`<span class="hint">${esc(use.label)}</span>`:''}${rows}
    ${here?stagePlanRelationFormHTML(path,use):enabled?`<button type="button" class="mini-btn" onclick="openStagePlanRelation('${path.id}','${stage.id}','${key}')">＋ 方案关系</button>`:''}
  </section>`;
}
