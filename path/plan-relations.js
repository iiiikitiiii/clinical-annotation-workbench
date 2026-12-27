// 第三页方案关系与分支编辑辅助逻辑，供主工作台与回归测试共用。
// 三类方案组合跟随本阶段或具体评估结果。禁止联用在个体安全管理里单独维护。
const PATH_REL_TYPES={
  alternative:{name:'备选择一',short:'备选择一',sym:'或',joiner:'与',color:'#6d4fc2',soft:'#f4f0fb',symmetric:true,fromLabel:'方案 A',toLabel:'方案 B',desc:'多个备选方案中择一采用，不能同时选',param:'优先选谁的依据（选填）'},
  concurrent:{name:'联合／同步',short:'联合／同步',sym:'＋',joiner:'与',color:'#0f8a52',soft:'#ecf8f2',symmetric:true,fromLabel:'方案 A',toLabel:'方案 B',desc:'组内方案需要联合或同期开展',param:'联合或同步说明（选填）'},
  contraindicated:{name:'禁止联用',short:'禁止联用',sym:'禁',joiner:'与',color:'#c4252d',soft:'#fdf0f0',symmetric:true,fromLabel:'方案 A',toLabel:'方案 B',desc:'因安全性原因禁止同时使用',param:'禁忌原因或出处（选填）'},
  sequential:{name:'先后序贯',short:'先后序贯',sym:'→',joiner:'→ 再',color:'#2c5ea8',soft:'#eef4fc',symmetric:false,fromLabel:'先做的方案',toLabel:'后做的方案',desc:'前者完成后再开展后者（适用于同阶段内有先后顺序的方案）',param:'间隔或衔接说明（选填，如 2–4 周后）'}
};
const PATH_REL_KEYS=Object.keys(PATH_REL_TYPES);
const DEFAULT_PLAN_REL_TYPE='alternative';

function planRelationMeta(type){
  if(!Object.hasOwn(PATH_REL_TYPES,type))throw new Error('未知方案关系类型');
  return PATH_REL_TYPES[type];
}
// 禁止联用是两张方案的安全约束，其他关系在所在任务或评估结果中按完整分组保存。
function planMembers(r){
  if(r.safety&&r.type==='contraindicated')return [r.from,r.to];
  if(!Array.isArray(r.plan_ids))throw new Error('方案分组缺少方案编号列表');
  return r.plan_ids;
}
function sameDecision(a,b){
  return ['stage_id','missing_id','outcome_id','node_id','edge_id'].every(k=>a[k]===b[k]);
}
function groupConflict(relations,candidate,ignoreId=''){
  const ids=planMembers(candidate),type=candidate.type;
  const order=new Map();
  const add=(a,b)=>{
    if(!order.has(a))order.set(a,new Set());
    order.get(a).add(b);
  };
  for(const r of relations){
    if(r.id===ignoreId)continue;
    const kind=r.type;
    const members=planMembers(r),both=members.filter(id=>ids.includes(id));
    const safety=type==='contraindicated'||kind==='contraindicated';
    if(!safety&&!sameDecision(r,candidate))continue;
    if(kind==='sequential'&&type==='sequential')members.slice(1).forEach((id,i)=>add(members[i],id));
    if(both.length<2)continue;
    if(kind===type){
      if(kind!=='sequential'||both.every((id,i)=>!i||ids.indexOf(id)>ids.indexOf(both[i-1]))){
        return '这些方案已在 '+r.id+' 中设置相同关系，请编辑已有关系。';
      }
    }else if(!safety||type==='concurrent'||kind==='concurrent'){
      return '与 '+r.id+'「'+planRelationMeta(r.type).short+'」冲突，请核对方案组合。';
    }
  }
  if(type==='sequential'){
    ids.slice(1).forEach((id,i)=>add(ids[i],id));
    const visiting=new Set(),done=new Set();
    function loop(id){
      if(visiting.has(id))return true;
      if(done.has(id))return false;
      visiting.add(id);
      for(const next of order.get(id)||[])if(loop(next))return true;
      visiting.delete(id);done.add(id);return false;
    }
    if(ids.some(loop))return '序贯顺序会形成循环，请调整先后顺序。';
  }
  return '';
}
// 将方案按当前路径阶段分组，方便医生在下拉框中快速找到同阶段方案配对。
function groupPlansByPathStage(path,route,plans){
  const planMap=new Map((plans||[]).map(p=>[p.id,p]));
  const assigned=new Set();
  const groups=[];
  if(path&&route?.rows?.length){
    for(const {stage} of route.rows){
      const stagePlans=[];
      for(const id of route.planIds?.get(stage.id)||[]){
        const plan=planMap.get(id);
        if(plan){stagePlans.push(plan);assigned.add(id);}
      }
      if(stagePlans.length)groups.push({label:stage.name||stage.id,stageId:stage.id,plans:stagePlans});
    }
  }
  const rest=(plans||[]).filter(p=>!assigned.has(p.id));
  if(rest.length)groups.push({label:groups.length?'其他方案':'全部方案',stageId:'',plans:rest});
  return groups;
}

// 单条简单条件（无「非」、仅 1 组 1 条）可在分支编辑中以紧凑单行展示，复杂组合再展开。
function isSimpleBranchCondition(edge){
  if(!edge||edge.stageCriterion)return false;
  return Array.isArray(edge.groups)&&edge.groups.length===1&&
    Array.isArray(edge.groups[0])&&edge.groups[0].length===1&&!edge.groups[0][0]?.neg;
}

// 校验分支边是否具备有效条件与去向；允许纯文本条件或结构化条件组。
function validateBranchEdge(edge,hasTarget,isWaiting,hasSource){
  if(!edge||edge.type!=='条件分支')return '';
  const text=String(edge.stageCriterion||'').trim();
  if(text){
    if(isWaiting&&isWaiting(text))return '请填写已获得的结果，结果待回时不要写成触发条件。';
  }else{
    const groups=edge.groups||[];
    const valid=groups.length>0&&groups.every(g=>g.length>0&&g.every(r=>
      r&&String(r.value||'').trim()&&(!isWaiting||!isWaiting(r.value))&&
      (!hasSource||hasSource(r.field))
    ));
    if(!valid)return '请填写有效的分支条件（结果待回不能作为分支条件）。';
  }
  if(!hasTarget)return '请选择该分支进入的方案。';
  return '';
}
