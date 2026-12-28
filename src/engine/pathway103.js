// treatment_path 保留完整树。旧格式仅投影可引用的结果和阶段，分支条件跟随结果。
function activePathway103(){
  return state.cancer==='乳腺癌' && state.treatment103?.result;
}
function updateTreatment103(value){
  const previous=state.treatment103;
  const initial=!previous && savedAnnotationSnapshot===JSON.stringify(caseAnnotations());
  state.treatment103=value;
  if(initial)savedAnnotationSnapshot=JSON.stringify(caseAnnotations());
  if(previous && JSON.stringify(previous.result)!==JSON.stringify(value.result)){
    document.dispatchEvent(new Event('input'));
  }
}
function projectPathway103(tree){
  const nodes=new Map(tree.nodes.map(n=>[n.id,n]));
  const plans=tree.recommendations.map(r=>{
    const n=nodes.get(r.outcome_id);
    const stage=nodes.get(n.stage_id);
    const refs=new Set(r.refs);
    const context=[];
    for(let x=n;x;x=nodes.get(x.parent)){
      for(const f of x.past||[])refs.add(f);
      if(x.p0)context.unshift('P0 紧急优先处理');
      if(x.type==='decision'||x.type==='branch')context.unshift(x.name);
      if(x.plan_relation)context.unshift(x.plan_relation==='AND'?'共同采用':'择一采用');
    }
    const details={};
    for(const key of ['content','schedule','start','adjustment','monitor','review','next','intervention','monitoring_and_followup','prevention','contingency','plan_timing']){
      if(n[key])details[key]=n[key];
    }
    if(context.length)details.path=context.join(' → ');
    if(n.priority)details.priority=n.priority;
    return {id:'P'+String(n.id).padStart(3,'0'),node_id:n.id,text:n.name,
      scenario:stage?.name||state.scenario,plan_type:n.type==='wait'?'其他处置':n.types?.join('＋')||stage?.name,
      subtypes:n.types||[],details,reasoning:n.decision_basis,drugs:[],
      judgment_ids:[...refs].filter(k=>k.startsWith('J')),fact_ids:[...refs].filter(k=>k.startsWith('F')),
      missing_ids:[...refs].filter(k=>k.startsWith('M'))};
  });
  let order=0;
  const stages=tree.nodes.filter(n=>n.type==='stage').map(n=>{
    if(!order||n.flow!=='同步开展')order++;
    return {id:'PT103-S'+n.id,name:n.name,order,judgment_ids:(n.refs||[]).filter(k=>k.startsWith('J')),
      plan_ids:plans.filter(p=>nodes.get(p.node_id).stage_id===n.id).map(p=>p.id),
      decision_mode:n.independent_decision_ids?.length?'条件分支':'方案明确'};
  });
  return {treatment_path:{version:'10.3',...tree},plans,
    paths:stages.length?[{id:'PT103',scenario:state.scenario,stages,relations:[],stage_relations:[]}]:[],
    treatment_stages:stages.map(s=>({id:'TS'+s.id,name:s.name,order:s.order,tasks:[{path_id:'PT103',stage_id:s.id}]}))};
}
