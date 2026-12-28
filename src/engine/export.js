/* ============ 导出当前病例的四步标注 ============ */
// 只选取标注字段；不遍历页面卡片，筛选、单条聚焦和折叠均不影响结果。
function annotationFields(row,keys){
  return Object.fromEntries(keys.filter(k=>row?.[k]!=null&&String(row[k]).trim()!=='').map(k=>[k,row[k]]));
}
// 首条依据与多选明细从同一份表单导出。
function annotationBases(item){
  const bases=[item,...item.additionalBases??[]].filter(entry=>entry.basis?.type)
    .map(entry=>annotationFields(entry.basis,['type','name','location','level']));
  return bases.length>1?{basis:bases[0],bases}:{basis:bases[0]};
}
function annotationFact(fact){
  const edit=readFactEdit(fact);
  const f={...fact,...edit};
  const initial=extractedFacts.get(f.id);
  const original=initial&&Object.fromEntries(Object.entries(initial).filter(([key,value])=>f[key]!==value));
  return {
    id:f.id,type:f.type,text:f.text,status:f.status,
    action:Object.keys(edit).some(k=>k!=='report_usage')?'pending':f.action,
    report_usage:f.action==='rejected'&&!factDrafts.has(f.id)?null:f.report_usage??null,
    source:f.src,report_id:f.reportId,report_title:f.reportTitle,
    report_section:f.reportSection,verbatim:f.verbatim,
    original:original&&Object.keys(original).length?original:undefined
  };
}
function annotationConditions(rows){
  const groups=(rows||[]).map(group=>group.filter(r=>r.field||r.value)
    .map(({field,op,value,neg})=>({field,op,value,neg:!!neg}))).filter(group=>group.length);
  if(groups.length)return {any_of:groups.map(all_of=>({all_of}))};
}
function personalFields(p){
  const rules=(p.safetyRules||[]).map(r=>annotationFields(r,['ae','grade','trigger','action','recover']))
    .filter(r=>Object.keys(r).length);
  const notes=(p.safetyNotes||[]).filter(n=>n.text?.trim()).map(({id,subject,text})=>({id,subject,text}));
  return {
    ...annotationFields(p,['intent','tier','reasoning','adjustment']),
    fact_ids:[...new Set(p.facts)],judgment_ids:[...new Set(p.basedOn)],
    safety_rules:rules.length?rules:undefined,safety_notes:notes.length?notes:undefined
  };
}
// 一处引用沿用计划级字段。多处引用时只有各自的 plan_uses 表示当前位置的个体标注。
function annotationPlanUses(owner){
  if(!owner.planUses)return;
  return Object.entries(owner.planUses).map(([id,entry])=>{
    const plan=state.plans.find(p=>p.id===id);
    if(!plan)throw new Error('请核对已删除方案的引用 '+id);
    return {plan_id:id,...annotationFields(entry,['scenario']),...personalFields({...plan,...entry})};
  });
}
function planProjection(){
  const uses=new Map();
  for(const path of state.paths)for(const stage of path.stages)for(const use of stageUses(path,stage,true)){
    for(const id of use.ids)uses.set(id,uses.has(id)?null:use);
  }
  return state.plans.map(plan=>{
    const use=uses.get(plan.id);
    // 单次引用的本例字段归属唯一，复用方案则按每个位置分别导出。
    return annotationPlan(plan,use?.owner.planUses?.[plan.id]?planForUse(plan,use):plan);
  });
}
function annotationPlan(p,personal=p){
  // 只读当前分类对应的字段，手填值优先于模板初值。
  const details=annotationFields(p.details[p.plan_type]??{},TYPE_FIELDS[p.plan_type]||[]);
  const drugs=planIncludesDrugs(p)?(p.drugs||[]).map(d=>{
    const fields=annotationFields(d,['药物名称','单次剂量','剂量单位','给药途径','给药日','给药频次']);
    return {id:d.safetyKey,...fields};
  }):[];
  const fields=personalFields(personal);
  const profiles=Object.fromEntries(Object.entries(p.safetyCases||{})
    .filter(([,s])=>s.baseline?.trim()||s.monitor?.trim())
    .map(([key,s])=>[key,annotationFields(s,['baseline','monitor'])]));
  return {
    id:p.id,text:p.text,scenario:p.scenario,plan_type:p.plan_type,subtypes:p.subtypes,
    subtype_link:p.subtypes?.length>1?p.subtype_link||'关系待确认':undefined,
    details:Object.keys(details).length?details:undefined,drugs:drugs.length?drugs:undefined,
    ...annotationFields(fields,['intent','tier']),...annotationFields(p,['evidence','contra']),
    ...annotationFields(fields,['reasoning','adjustment']),
    fact_ids:fields.fact_ids,judgment_ids:fields.judgment_ids,...annotationBases(p),
    safety_rules:fields.safety_rules,safety_cases:Object.keys(profiles).length?profiles:undefined,
    safety_notes:fields.safety_notes
  };
}
function annotationPaths(){
  const timeline=treatmentLocations();
  return state.paths.map(path=>{
    const links=stageConnections(path);
    return {
      id:path.id,name:path.name,status:path.status,
      scenario:path.scenario||undefined,
      stages:path.stages.map((s,i)=>({id:s.id,name:s.name,order:timeline.get(taskKey(path.id,s.id)).number,status:s.status,plan_ids:s.plans,
        decision_mode:s.decisionMode,scenario:s.scenario||undefined,plan_uses:annotationPlanUses(s),
        ref:s.ref||undefined,judgment_ids:[...(s.basedOn||[])],pending:s.pending?.length?s.pending:undefined,
        gap:links.find(r=>r.from===s.id&&r.to===path.stages[i+1]?.id&&r.type==='序贯')?.timing||undefined,
        join:forwardSources(links,s.id).size>1?s.join:undefined,
        parallel_start:s.parallelStart&&!forwardSources(links,s.id).size?true:undefined,
        decisions:s.missingLinks?.length?stageDecisions(s):undefined})),
      stage_relations:exportStageConnections(links),
      relations:path.relations.map(({id,type,from,to,param,note,plan_ids,stage_id,missing_id,outcome_id,node_id,edge_id,safety})=>
        ({id,type,from,to,param,note,plan_ids,stage_id,missing_id,outcome_id,node_id,edge_id,safety})),
      network:path.network?.nodes.length?{entry:path.network.entry,nodes:path.network.nodes.map(n=>({
        id:n.id,stage_id:n.stage,type:n.type,...annotationFields(n,['name','ref']),plan_id:n.plan||undefined,
        edges:n.edges.map(e=>({to:e.to,type:e.type,edge_id:e.planEdgeId,plan_uses:annotationPlanUses(e),...annotationFields(e,['basis','timing']),criterion:e.stageCriterion||undefined,
          conditions:annotationConditions(e.groups),additional_plan_ids:e.extraPlans?.length?[...e.extraPlans]:undefined}))
      }))}:undefined
    };
  });
}
// 时间轴索引只引用原记录。任务本身的数据仍从 paths 读取，不能重复导出两份可编辑字段。
function annotationTreatmentStages(){
  const groups=treatmentStages();
  if(!validateTreatmentStages(state.paths,groups))throw new Error('治疗阶段引用不完整');
  return groups.map(phase=>({
    id:phase.id,name:treatmentStageTitle(phase),order:phase.order,
    tasks:phase.tasks.map(t=>({path_id:t.pid,stage_id:t.sid}))
  }));
}
function caseAnnotations(){
  const issues=state.existingIssues.filter(hasIssueContent);
  const linkedGaps=linkedGapIds();
  // 输入框内的序号不写入正文，按 M 编号逐项保留原始内容和方案引用。
  const gaps=state.missingInformation.filter(g=>linkedGaps.has(g.id)||hasMissingInfoContent(g));
  return {
    case_id:workbenchCase.id,
    ...(workbenchCase.simulated ? {simulated:true} : {}),
    cancer:state.cancer,scenario:state.scenario,
    facts:facts.map(annotationFact).filter(f=>f.id!==review.newId||f.text.trim()||f.verbatim.trim()),
    judgments:state.judgments.filter(hasJudgmentContent).map(j=>({
      id:j.id,text:j.text,category:j.category,fact_ids:j.facts,certainty:j.certainty,reason:j.reason,
      ...clinicalFields(j),
      ...annotationBases(j),
      gaps:activeJudgmentGaps(j).filter(g=>g.item?.trim()||g.accept?.trim()||linkedGaps.has(g.id))
        .map(({id,item,accept})=>({...(linkedGaps.has(id)?{id}:{}),item,accept}))
    })),
    ...(gaps.length?{missing_information:gaps.map(g=>({
      id:g.id,item:g.item,insufficiency:g.insufficiency,decision_impact:g.decisionImpact,
      ...annotationBases(g)
    }))}:{}),
    // 已发生问题独立导出一次，空白占位只在草稿中保留。
    ...(activePathway103()?projectPathway103(activePathway103()):{
    ...(issues.length?{existing_issues:issues.map(({id,problem,action,management,planIds})=>({
      id,problem,action,management,plan_ids:[...planIds]
    }))}:{}),
    plans:planProjection(),
    paths:annotationPaths(),
    treatment_stages:annotationTreatmentStages()}),
    negative_rubrics:state.negativeRubrics.map(item=>{
      const draft=rubricDrafts.get(item.id);
      const {id,category,description,severity,penalty,trigger,exception,refs,confirmed}=draft||item;
      return {id,category,description,severity,penalty:penalty===''?null:Number(penalty),
        trigger,exception,refs,confirmed:!draft&&confirmed};
    })
  };
}
function hasBranchDraftChanges(){
  return Boolean((activeGapBranch&&(queuedTemplates(activeGapBranch.branch).length||JSON.stringify(activeGapBranch.branch)!==activeGapBranch.initial))||
    (nodeBranchDraft&&editingBranchNode&&(nodeBranchDraft.node.edges.some(e=>queuedTemplates(e).length)||
      JSON.stringify(nodeBranchDraft.node.edges)!==nodeBranchDraft.initial)));
}
function exportCaseJSON(){
  let url,link;
  try{
    const data=caseAnnotations();
    const file=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json;charset=utf-8'});
    url=URL.createObjectURL(file);
    link=document.createElement('a');
    link.href=url;
    link.download=data.case_id+'.json';
    document.body.append(link);
    link.click();
    savedAnnotationSnapshot=JSON.stringify(data);
    toast('已发起下载 · '+link.download+(hasBranchDraftChanges()||groupDraftChanged()?'（不含未保存的分支或方案关系修改）':''));
  }catch(error){
    console.error('导出 JSON 失败',error);
    toast('导出失败，请检查当前标注并重试');
  }finally{
    link?.remove();
    if(url)setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
}
let savedAnnotationSnapshot=JSON.stringify(caseAnnotations());
// 存在未导出的标注修改时，刷新或关闭页面前提醒，避免误操作丢数据。
window.addEventListener('beforeunload',event=>{
  // 线上由共享草稿控制器检查仍未收到服务器确认的内容。
  if(workbenchCase.online)return;
  try{
    if(hasBranchDraftChanges()||groupDraftChanged()||(savedAnnotationSnapshot&&JSON.stringify(caseAnnotations())!==savedAnnotationSnapshot)){
      event.preventDefault();
      event.returnValue='';
    }
  }catch{}
});
