// 同一张方案卡只定义一次。直接引用、每条评估结果和旧决策网络的边分别持有本次使用的标注。
// 临时编辑分支只展示草稿。导出始终沿保存后的阶段、分支、边读取，不能使用当前展开的卡片。
function stageUses(path,stage,savedOnly=false){
  const branches=stagePlanBranches(path,stage,savedOnly);
  const direct=[...stage.plans];
  if(path.network?.nodes.length){
    const inBranch=new Set(branches.flatMap(b=>b.ids));
    for(const id of stagePlanIds(path).get(stage.id)||[]){
      if(!inBranch.has(id)&&!direct.includes(id))direct.push(id);
    }
  }
  return [{path,stage,key:'',ids:direct,owner:stage,label:'',draft:false},
    ...branches.map(b=>({path,stage,key:b.key,ids:b.ids,owner:b.branch,label:b.label,draft:b.draft}))];
}
// 方案列表和编辑卡按同一时间轴定位引用。每个使用位置只读取一次，位置顺序不改变方案或导出顺序。
function planUsesById(){
  const order=treatmentLocations();
  const rank=new Map([...order.keys()].map((key,i)=>[key,i]));
  const position=u=>order.get(taskKey(u.path.id,u.stage.id));
  const uses=state.paths.flatMap(p=>p.stages.flatMap(s=>stageUses(p,s))).sort((a,b)=>{
    const x=position(a),y=position(b);
    return x.number-y.number||rank.get(taskKey(x.pid,x.sid))-rank.get(taskKey(y.pid,y.sid));
  });
  const byId=new Map();
  for(const use of uses)for(const id of new Set(use.ids)){
    if(!byId.has(id))byId.set(id,[]);
    byId.get(id).push(use);
  }
  return byId;
}
function scopeFor(path,stage,key=''){
  return stageUses(path,stage,true).find(u=>u.key===key);
}
// 有明确的阶段场景时优先使用。自由书写的阶段名不作模糊匹配，也不覆盖方案的固定分类。
function stageScenario(path,stage){
  const name=stage.name?.trim();
  return stage.scenario||(cfg().scenarios.includes(name)?name:'')||path.scenario||state.scenario||'';
}
function setStageScenario(pid,sid,value){
  const stage=gapStage(pid,sid);
  if(!stage||value&&!cfg().scenarios.includes(value))return;
  if(value)stage.scenario=value;else delete stage.scenario;
  pinPathStage(pid,sid);
  render();
}
const patientFields=['intent','tier','reasoning','adjustment','facts','basedOn','safetyNotes','safetySeq','safetyRules'];
function planForUse(plan,use){
  if(!use)return plan;
  const local=use.owner.planUses?.[plan.id];
  const model={...plan};
  for(const key of patientFields){
    const value=local&&Object.hasOwn(local,key)?local[key]:plan[key];
    model[key]=typeof value==='object'?structuredClone(value):value;
  }
  model.scenario=local?.scenario||stageScenario(use.path,use.stage)||plan.scenario;
  return model;
}
// 仅保存手工调整的字段。查看、折叠或修改共享属性均不生成本例数据。
function updatePlanUse(plan,use,model){
  if(!use)return;
  const owner=use.owner;
  const patch={};
  if(model.scenario&&model.scenario!==(stageScenario(use.path,use.stage)||plan.scenario))patch.scenario=model.scenario;
  for(const key of patientFields){
    const val=model[key],original=plan[key];
    if(JSON.stringify(val)!==JSON.stringify(original)&&val!==undefined)patch[key]=val;
  }
  if(Object.keys(patch).length)(owner.planUses??={})[plan.id]=patch;
  else if(owner.planUses){
    delete owner.planUses[plan.id];
    if(!Object.keys(owner.planUses).length)delete owner.planUses;
  }
}
function eachUseData(callback){
  for(const path of state.paths){
    for(const s of path.stages){
      callback(s);
      for(const link of s.missingLinks||[])for(const branch of link.branches)callback(branch);
    }
    for(const n of path.network?.nodes||[])for(const e of n.edges)callback(e);
  }
  if(activeGapBranch)callback(activeGapBranch.branch);
  for(const edge of nodeBranchDraft?.node.edges||[])callback(edge);
}
function removeUseData(owner,id){
  if(!owner?.planUses)return;
  delete owner.planUses[id];
  if(!Object.keys(owner.planUses).length)delete owner.planUses;
}
function cleanPlanUses(path){
  for(const s of path.stages){
    for(const use of stageUses(path,s,true)){
      for(const id of Object.keys(use.owner.planUses||{}))if(!use.ids.includes(id))removeUseData(use.owner,id);
    }
  }
}
// 展开位置是页面状态。按来源编号、任务和具体结果精确定位，不能用方案编号猜测当前分支。
let planView=null;
function currentPlanView(index){
  if(!planView)return null;
  const {id,pid,sid,key,inList}=planView;
  const plan=state.plans.find(p=>p.id===id);
  if(!plan)return null;
  const places=(index||planUsesById()).get(id)||[];
  if(!pid)return places.length?null:{plan,places,inList:true};
  const use=places.find(u=>u.path.id===pid&&u.stage.id===sid&&u.key===key);
  if(!use)return null;
  return {plan,use,places,inList};
}
function closePlanView(){
  const opener=planView?.inList&&document.getElementById('plan-toggle-'+planView.id);
  planView=null;
  render();
  if(opener)opener.focus();
}
function toggleModulePlan(id,pid,sid,key){
  if(!planView?.inList&&planView?.id===id&&planView.pid===pid&&planView.sid===sid&&planView.key===key)closePlanView();
  else openPlanCard(id,false,pid,sid,key);
}
function inlinePlanHost(stageId,key=''){
  return `<div data-inline-plan="${esc(key)}" data-use-stage="${esc(stageId)}"></div>`;
}
function planUseButton(path,stage,key,id){
  const plan=state.plans.find(p=>p.id===id);
  if(!plan)return esc(stagePlanName(id,plan));
  const use=stageUses(path,stage).find(u=>u.key===key);
  const value=use?.owner.planUses?.[id]?.tier??plan.tier;
  const open=!planView?.inList&&planView?.id===id&&planView.pid===path.id&&planView.sid===stage.id&&planView.key===key;
  return `<button type="button" class="pz-ref-open plan-at-use" aria-expanded="${open}" data-use-id="${esc(id)}" data-use-key="${esc(key)}"
    onclick="toggleModulePlan('${id}','${path.id}','${stage.id}','${key}')"><span class="rx-id">${esc(id)}</span>
    <span data-stage-plan-name="${id}">${esc(stagePlanName(id,plan))}</span>
    <span data-use-tier>${esc(value||'')}</span></button>`;
}
