// 正式导出只面向已录入的标注。共享草稿还要保留未确认的事实、分支和
// 稳定编号。报告、模型原文、展开状态、当前页和搜索内容均不属于草稿。
function templateKey(tpl){
  for(const cancer of CANCERS){
    if(CANCER_CFG[cancer].templates.includes(tpl))return [cancer,tpl.name,tpl.scenario,tpl.type];
  }
  throw new Error('找不到方案模板来源');
}
function lookupTemplate([cancer,name,scenario,type]){
  const tpl=CANCER_CFG[cancer]?.templates.find(t=>t.name===name&&t.scenario===scenario&&t.type===type);
  if(!tpl)throw new Error('草稿中的方案模板已变更，请核对模板版本');
  return tpl;
}
// 每个病例都保存完整的固定结论、问题处置和治疗阶段。版本不随医生本次填写的字段变化。
function captureDraft(){
  const {cancer,scenario,judgments,missingInformation,existingIssues,plans,negativeRubrics,paths,checklist}=state;
  const auto=scenarioPath?.path;
  const queue=branch=>queuedTemplates(branch).map(templateKey);
  const gap=activeGapBranch;
  const node=nodeBranchDraft;
  const relation=relEditorState&&JSON.stringify(draftRel)!==relEditorState.initial?{editor:relEditorState,draft:draftRel}:null;
  return JSON.stringify({
    version:5,facts,
    annotations:{cancer,scenario,judgments,missingInformation,existingIssues,plans,negativeRubrics,paths,checklist,
      ...(state.treatment103?{treatment103:state.treatment103}:{}),
      treatmentStages:state.treatmentStages??treatmentStages()},
    review:{newId:review.newId,reportId:review.reportId,section:review.section,
      drafts:[...factDrafts],beforeDeletion:[...review.beforeDeletion]},
    pathwayId:paths.includes(state.pathway)?state.pathway.id:'',
    autoPathId:auto&&!state.treatmentStages&&paths.includes(auto)&&JSON.stringify(auto)===scenarioPath.snapshot?auto.id:'',
    counters:{judgment:judgmentSeq,missing:missingInfoSeq,issue:issueSeq,plan:planSeq,path:pathIdSeq,rubric:rubricSeq,
      gaps:[...judgmentGapSeq],stages:[...stageIdSeq],relations:[...relationIdSeq]},
    templates:plans.filter(p=>planTemplates.has(p)).map(p=>[p.id,templateKey(planTemplates.get(p))]),
    rubrics:[...rubricDrafts],
    picker:activeStageBranchPicker?.item?activeStageBranchPicker:null,
    gap:gap&&(gap.isNew||queuedTemplates(gap.branch).length||JSON.stringify(gap.branch)!==gap.initial)?
      {edit:{...gap,error:''},queue:queue(gap.branch)}:null,
    node:node&&editingBranchNode&&(node.node.edges.some(e=>queuedTemplates(e).length)||JSON.stringify(node.node.edges)!==node.initial)?
      {edit:node,focus:focusedBranchIndex,queues:node.node.edges.map(queue)}:null,
    relation
  });
}

// 只在加载病例资料、校验预填内容后执行一次。保留原始预抽事实的对照表，
// 恢复路径别名与模板对象引用，否则再次编辑时会出现编号重用或重复建卡。
function restoreDraft(draft){
  const {annotations:a,review:r,counters:seq,gap,node,relation,picker}=draft;
  if(draft.version!==5||!a||Object.hasOwn(a,'relations')||(a.cancer&&!CANCERS.includes(a.cancer))||
    !Array.isArray(draft.facts)||workbenchCase.facts.some(f=>!draft.facts.some(v=>v.id===f.id))||
    ![a.judgments,a.missingInformation,a.plans,a.paths,a.negativeRubrics].every(Array.isArray)){
    throw new Error('服务器草稿与当前病例不匹配，请核对草稿版本');
  }
  // 恢复前校验固定编号和最大已用序号，避免在下一次新增时复用已有的引用。
  assertFixedJudgments(a.judgments);
  const gapCounters=new Map(seq.gaps);
  if(!Number.isSafeInteger(seq.judgment)||a.judgments.some(j=>Number(j.id.slice(1))>seq.judgment||
    j.gaps.some(g=>!Number.isSafeInteger(gapCounters.get(j.id))||Number(g.id.split('-G')[1])>gapCounters.get(j.id)))){
    throw new Error('临床结论或不确定原因的编号无效，请核对草稿。');
  }
  if(!validateTreatmentStages(a.paths,a.treatmentStages)){
    throw new Error('治疗阶段及任务引用无效，请核对草稿。');
  }
  const ids=new Set(a.plans.map(p=>p.id));
  if(!Array.isArray(a.existingIssues)||!Number.isSafeInteger(seq.issue)||seq.issue<0||
    new Set(a.existingIssues.map(row=>row.id)).size!==a.existingIssues.length||
    a.existingIssues.some(row=>!/^C\d{3,}$/.test(row.id)||Number(row.id.slice(1))<1||Number(row.id.slice(1))>seq.issue||
      ![row.problem,row.action,row.management].every(value=>typeof value==='string')||
      !Array.isArray(row.planIds)||new Set(row.planIds).size!==row.planIds.length||row.planIds.some(id=>!ids.has(id)))){
    throw new Error('已有问题的处置记录或关联方案无效，请核对草稿');
  }
  if(relation&&(typeof relation.editor?.key!=='string'||!Array.isArray(relation.draft?.plan_ids))){
    throw new Error('方案关系缺少引用位置或方案编号，请核对草稿。');
  }
  facts.splice(0,facts.length,...draft.facts);
  Object.assign(state,a);
  treatmentUndo=null;
  planView=null;
  issueSeq=seq.issue;
  const pathById=id=>state.paths.find(p=>p.id===id);
  state.pathway=draft.pathwayId?pathById(draft.pathwayId):{stages:[],gates:[],network:{entry:'',seq:0,nodes:[],safety:[]}};
  const auto=pathById(draft.autoPathId);
  // 只有未手动调整的自动提纲可随病例场景替换。
  if(auto&&JSON.stringify(editableTreatmentStages())===JSON.stringify(initialTreatmentStages(state.paths)))delete state.treatmentStages;
  scenarioPath=auto?{path:auto,snapshot:JSON.stringify(auto)}:null;
  const restoreMap=(map,entries)=>{
    map.clear();
    for(const [key,value] of entries)map.set(key,value);
  };
  Object.assign(review,{newId:r.newId,reportId:r.reportId,section:r.section});
  restoreMap(factDrafts,r.drafts);
  restoreMap(review.beforeDeletion,r.beforeDeletion);
  judgmentSeq=seq.judgment;missingInfoSeq=seq.missing;planSeq=seq.plan;pathIdSeq=seq.path;rubricSeq=seq.rubric;
  restoreMap(judgmentGapSeq,seq.gaps);
  restoreMap(stageIdSeq,seq.stages);
  restoreMap(relationIdSeq,seq.relations);
  restoreMap(rubricDrafts,draft.rubrics);
  for(const [id,key] of draft.templates){
    planTemplates.set(state.plans.find(p=>p.id===id),lookupTemplate(key));
  }
  pinnedStageRows.clear();
  activeStageBranchPicker=picker;
  activeGapBranch=gap?.edit||null;
  if(gap)branchTemplates.set(activeGapBranch.branch,gap.queue.map(lookupTemplate));
  nodeBranchDraft=node?.edit||null;
  editingBranchNode=nodeBranchDraft?.node.id||'';
  focusedBranchIndex=node?.focus??null;
  if(node){
    nodeBranchDraft.targets.forEach(target=>branchCreatedTargets.add(target));
    nodeBranchDraft.node.edges.forEach((edge,i)=>branchTemplates.set(edge,node.queues[i].map(lookupTemplate)));
  }
  resetDraftRel();
  if(relation){
    relEditorState=relation.editor;
    draftRel=relation.draft;
  }
  const pending=activeGapBranch||relEditorState||picker||
    (node&&{pid:state.pathway.id,sid:nodeBranchDraft.node.stage});
  state.activePath=pending?.pid||state.paths[0]?.id||'';
  if(pending){
    uiOpen.pathZone=true;
    pinPathStage(pending.pid,pending.sid);
  }
  // 在挂载表单前验证恢复后的字段，异常时不允许将空台或半份记录写回服务器。
  caseAnnotations();
}
