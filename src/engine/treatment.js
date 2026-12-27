// 阶段号控制执行和显示顺序。同号并行，每一行独立记录方案和分支。
const taskKey=(pid,sid)=>pid+'/'+sid;
const taskRef=(pid,sid)=>({pid,sid});
function initialTreatmentStages(paths){
  const phases=[];
  let order=0;
  for(const path of paths){
    const groups=stageListStructure(path,stageConnections(path)).numbered;
    for(const group of groups){
      order++;
      for(const task of group)phases.push({id:'PH'+(phases.length+1),name:'',tasks:[taskRef(path.id,task.id)],order});
    }
  }
  return phases;
}
// 稳定排序保留同号行当前的相对顺序。先按原位置确定未填写的序号，读取时不改写共享草稿。
const byTreatmentOrder=(a,b)=>a.order-b.order;
function treatmentStages(){
  if(!state.treatmentStages)return initialTreatmentStages(state.paths);
  return state.treatmentStages.map((phase,i)=>phase.order===undefined?{...phase,order:i+1}:phase).sort(byTreatmentOrder);
}
function editableTreatmentStages(){
  return structuredClone(treatmentStages());
}
function changeTreatmentOrder(id,value){
  const text=String(value).trim(),order=Number(text);
  if(!/^[0-9]+$/.test(text)||!Number.isSafeInteger(order)||order<1)return treatmentIssue('阶段序号只能填写正整数。');
  const phases=editableTreatmentStages(),phase=phases.find(g=>g.id===id);
  if(!phase)return treatmentIssue('找不到要调整的治疗阶段。');
  if(phase.order===order)return true;
  phase.order=order;
  return commitTreatmentLayout(phases.sort(byTreatmentOrder),{renumber:true});
}
function treatmentStageTitle(phase){
  const {pid,sid}=phase.tasks[0];
  return gapStage(pid,sid)?.name||'未命名阶段';
}
function treatmentLocations(phases=treatmentStages()){
  const result=new Map();
  phases.forEach(phase=>{
    const {pid,sid}=phase.tasks[0];
    result.set(taskKey(pid,sid),{pid,sid,phase,number:phase.order,label:treatmentStageTitle(phase)});
  });
  return result;
}
function treatmentLocation(pid,sid){
  return treatmentLocations().get(taskKey(pid,sid));
}
function alignTaskConnections(places,pid,sid,rows){
  const origin=places.get(taskKey(pid,sid));
  const peers=new Map();
  for(const row of rows){
    const target=places.get(taskKey(pid,row.to));
    if(!target)return '请选择要连接的阶段。';
    if(target.number===origin.number)return '相同序号的阶段并行执行，不能设置前后连接。请先修改阶段序号。';
    if(row.type==='返回复评'){
      if(target.number>=origin.number)return '返回复评需要选择前面的阶段。';
      continue;
    }
    if(target.number<origin.number)return '请选择后续阶段，或将关系改为返回复评。';
    if(!peers.has(target.number))peers.set(target.number,new Set());
    peers.get(target.number).add(row.to);
  }
  for(const row of rows){
    const target=places.get(taskKey(pid,row.to));
    row.parallel=row.type!=='返回复评'&&peers.get(target.number).size>1;
  }
  return '';
}
// 位置索引不包含方案副本。每个任务必须恰好出现一次，避免旧分支在恢复草稿后失去入口。
function validateTreatmentStages(paths,phases){
  const remaining=new Set(paths.flatMap(p=>p.stages.map(s=>taskKey(p.id,s.id))));
  const ids=new Set();
  return Array.isArray(phases)&&phases.every(g=>{
    if(!/^PH[1-9][0-9]*$/.test(g?.id)||ids.has(g.id)||typeof g.name!=='string'||!Array.isArray(g.tasks)||g.tasks.length!==1)return false;
    if(Object.hasOwn(g,'order')&&(!Number.isSafeInteger(g.order)||g.order<1))return false;
    ids.add(g.id);
    const t=g.tasks[0];
    return typeof t?.pid==='string'&&typeof t.sid==='string'&&remaining.delete(taskKey(t.pid,t.sid));
  })&&!remaining.size;
}
function treatmentIssue(message){
  toast(message);
  return false;
}
function phaseEditorBusy(){
  return state.paths.some(p=>p.stages.some(s=>stageRelationDrafts.has(s)));
}
function treatmentSignature(){
  return JSON.stringify([treatmentStages().map(g=>[g.id,g.order,g.tasks]),state.paths.map(p=>[p.id,stageLayoutSignature(p)])]);
}
let treatmentUndo=null;
function canUndoTreatmentOrder(){
  return Boolean(treatmentUndo&&treatmentUndo.after===treatmentSignature());
}
function undoTreatmentOrder(){
  if(!canUndoTreatmentOrder())return treatmentIssue('阶段已变更，不能撤销这次改号。');
  if(phaseEditorBusy())return treatmentIssue('请先保存或取消正在编辑的连接。');
  const {groups,snapshots,implicit}=treatmentUndo;
  // 只恢复序号和连接。名称与方案由阶段记录持有，保留后续修改。
  for(const [path,before] of snapshots)restoreStageLayout(path,before);
  if(implicit)delete state.treatmentStages;
  else state.treatmentStages=groups;
  treatmentUndo=null;
  render();
}
// 只在计算执行连接时把同号行放在一起。不向界面或草稿插入分组。
function numberedPathRows(pid,phases,items){
  const byNumber=new Map();
  phases.forEach(phase=>{
    const number=phase.order;
    const task=phase.tasks[0];
    if(task.pid!==pid)return;
    if(!byNumber.has(number))byNumber.set(number,[]);
    byNumber.get(number).push(items.get(task.sid));
  });
  return [...byNumber.keys()].sort((a,b)=>a-b).map(n=>byNumber.get(n));
}
// 先核对所有原路径，保留医生输入的间隔、条件和节点连接。跳号时，
// 不从图的深度反推执行顺序，以免改写其他阶段的标注。
function projectedLayout(path,phases,additional,removed){
  const items=new Map(path.stages.map(s=>[s.id,s]));
  if(additional?.pid===path.id)items.set(additional.item.id,additional.item);
  const groups=numberedPathRows(path.id,phases,items);
  const order=groups.flat();
  if(order.some(s=>!s))return {error:'找不到对应阶段，请核对阶段引用。'};
  const before=stageConnections(path);
  const omitted=id=>removed.has(taskKey(path.id,id));
  const base=before.filter(e=>!omitted(e.from)&&!omitted(e.to));
  const original=numberedPathRows(path.id,treatmentStages(),items);
  const sameGroups=groups.length===original.length&&groups.every((g,i)=>g.length===original[i].length&&g.every(s=>original[i].includes(s)));
  if(sameGroups)return {base,rows:base,order,unchanged:order.every((s,i)=>s===path.stages[i])};
  if(!groups.length)return {base,rows:[],order};
  // 旧网络可能含条件分叉、复评和手工汇合。它们有独立临床含义，不能变成相邻两组的全连接。
  if(before.some(r=>r.node||r.type!=='序贯')){
    const position=new Map();
    groups.forEach((g,i)=>g.forEach(s=>position.set(s.id,i)));
    const rows=[];
    const peers=new Map();
    for(const r of base){
      const a=position.get(r.from),b=position.get(r.to);
      const protectedLink=r.node||r.type!=='序贯'||r.timing||r.criterion||r.edge.basis||r.edge.groups?.length;
      if(protectedLink&&((r.type==='返回复评'&&a<=b)||(r.type!=='返回复评'&&a>=b))){
        const from=items.get(r.from)?.name||r.from,to=items.get(r.to)?.name||r.to;
        return {error:'序号与「'+from+'」到「'+to+'」的'+r.type+'连接冲突，请先在高级设置核对连接。'};
      }
      if(!protectedLink&&a>=b)continue;
      rows.push({...r});
      if(r.type==='返回复评')continue;
      const key=r.from+'/'+b;
      if(!peers.has(key))peers.set(key,new Set());
      peers.get(key).add(r.to);
    }
    for(const r of rows)r.parallel=r.type!=='返回复评'&&peers.get(r.from+'/'+position.get(r.to)).size>1;
    const rootParallel=new Set(groups[0].length>1?groups[0].map(s=>s.id):[]);
    return {base,rows,order,rootParallel};
  }
  return planNumberedStages(base,groups);
}
function commitTreatmentLayout(phases,{additional,removed=new Set(),renumber=false}={}){
  if(phaseEditorBusy())return treatmentIssue('请先保存或取消正在编辑的连接。');
  const changes=new Map();
  for(const path of state.paths){
    const change=projectedLayout(path,phases,additional,removed);
    if(change.error)return treatmentIssue(change.error);
    if(!change.unchanged)changes.set(path,change);
  }
  const projected=state.paths.map(p=>({id:p.id,stages:changes.get(p)?.order??p.stages}));
  if(!validateTreatmentStages(projected,phases))return treatmentIssue('阶段引用不完整，已保留原顺序。');
  const groups=treatmentStages(),implicit=!state.treatmentStages;
  const snapshots=renumber?[...changes.keys()].map(path=>[path,stageLayoutSnapshot(path)]):[];
  if(removed.size)removeTreatmentReferences(removed);
  for(const [path,change] of changes){
    applyStageLayout(path,change);
  }
  state.treatmentStages=phases;
  treatmentUndo=renumber?{groups,snapshots,implicit,after:treatmentSignature()}:null;
  if(removed.size){
    let count=0;
    for(const p of state.paths)count+=removeDetachedRelations(p.id);
    notifyDetachedRelations(count);
  }
  return true;
}
function removeTreatmentReferences(removed){
  const gone=(pid,sid)=>removed.has(taskKey(pid,sid));
  const ownerGone=d=>d&&gone(d.pid,d.sid);
  if(ownerGone(activeGapBranch))activeGapBranch=null;
  if(ownerGone(activeStageBranchPicker))activeStageBranchPicker=null;
  if(ownerGone(relEditorState))resetDraftRel();
  if(ownerGone(planView))planView=null;
  for(const p of state.paths){
    if(!p.stages.some(s=>gone(p.id,s.id)))continue;
    stageIdSeq.set(p.id,Math.max(stageIdSeq.get(p.id)||0,maxNumericId(p.stages,/-S([0-9]+)$/)));
    for(const s of p.stages)if(gone(p.id,s.id))pinnedStageRows.delete(stageRowId(p.id,s.id));
    p.stageLinks=p.stageLinks.filter(r=>!gone(p.id,r.from)&&!gone(p.id,r.to));
    if(!p.network)continue;
    const deleted=new Set(p.network.nodes.filter(n=>gone(p.id,n.stage)).map(n=>n.id));
    if(p===state.pathway&&deleted.has(editingBranchNode))clearBranchEditState();
    p.network.nodes=p.network.nodes.filter(n=>!deleted.has(n.id));
    for(const n of p.network.nodes)n.edges=n.edges.filter(e=>!deleted.has(e.to));
    if(deleted.has(p.network.entry))p.network.entry='';
  }
}
function focusTreatmentName(pid,sid){
  const row=document.getElementById(stageRowId(pid,sid));
  const field=row?.querySelector('.pz-stage-name');
  field?.focus({preventScroll:true});
  field?.select();
  row?.scrollIntoView({block:'nearest'});
}
function addTreatmentStage(){
  if(phaseEditorBusy())return treatmentIssue('请先保存或取消正在编辑的连接。');
  const groups=editableTreatmentStages();
  const order=groups.reduce((max,g)=>Math.max(max,g.order),0)+1;
  if(!Number.isSafeInteger(order))return treatmentIssue('阶段序号过大，请先调小最大序号。');
  const last=groups.at(-1)?.tasks[0];
  let p=state.paths.find(x=>x.id===last?.pid)||state.paths[0];
  if(!p){
    p={id:pathNextId(),name:'治疗计划',scenario:state.scenario,stages:[],relations:[],stageLinks:[]};
    state.paths.push(p);
  }
  const stage=newEmptyStage(p.id,pathLocalSeq(stageIdSeq,p,p.stages,/-S([0-9]+)$/));
  stage.name='阶段 '+order;
  const id='PH'+(1+maxNumericId(groups,/^PH([0-9]+)$/));
  groups.push({id,name:'',order,tasks:[taskRef(p.id,stage.id)]});
  if(!commitTreatmentLayout(groups,{additional:{pid:p.id,item:stage}}))return;
  state.activePath=p.id;uiOpen.pathZone=true;
  render();focusTreatmentName(p.id,stage.id);
}
function removeTreatmentStage(id){
  const phases=editableTreatmentStages(),phase=phases.find(g=>g.id===id);
  if(!phase)return;
  if(!confirm('确定删除治疗阶段「'+treatmentStageTitle(phase)+'」吗？\n相关分支、引用和本例补充将一并移除，方案卡仍会保留。'))return;
  const {pid,sid}=phase.tasks[0];
  const removed=new Set([taskKey(pid,sid)]);
  if(commitTreatmentLayout(phases.filter(g=>g.id!==id),{removed}))render();
}
