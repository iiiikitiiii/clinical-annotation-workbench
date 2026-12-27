// 病例字段只保留一份。路径编辑器、React 表单和导出使用相同的记录与稳定编号。
const facts=structuredClone(workbenchCase.facts);
const state={missingInformation:[],existingIssues:[],...structuredClone(workbenchCase.annotations),mode:'A',step:1,
  activePath:'',collapsed:{}};
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
const uiFocus={}, uiAll={}, uiOpen={};
const factDrafts=new Map();
// 只保留预抽字段的初值，便于对照人工修正。补录事实没有预抽值。
const extractedFacts=new Map(facts.map(({id,type,text,verbatim,status})=>[id,{type,text,verbatim,status}]));
const review = { drafts: factDrafts, beforeDeletion: new Map(), newId: null, reportId: '', section: null };
function canLinkJudgmentFact(f){
  return Boolean(f?.text?.trim())&&f.action!=='rejected';
}
function readFactEdit(f){
  const edit={...factDrafts.get(f.id)};
  if(f.id===review.newId&&review.reportId){
    edit.reportId=review.reportId;
    edit.reportTitle=workbenchCase.reports.find(report=>report.id===review.reportId)?.label;
    if(review.section!==null&&review.section>=0)edit.reportSection=review.section;
  }
  return edit;
}
function maxNumericId(rows, pattern){
  return Math.max(0,...rows.map(row=>Number(pattern.exec(row.id)?.[1])||0));
}
const JUDGMENT_CERTAINTIES=[
  ['明确','现有资料足以支持判断'],
  ['倾向','已有支持证据，但仍不能确认'],
  ['暂无法判断','现有资料不足，或证据有冲突']
];
function needsJudgmentGap(j){return j.certainty==='倾向'||j.certainty==='暂无法判断'}
function activeJudgmentGaps(j){return needsJudgmentGap(j)?j.gaps:[]}
// 结论可有多条缺失项。单独编号可让分支在说明改名、增删或调序后仍引用同一项。
const judgmentGapSeq=new Map();
function nextJudgmentGapId(j){
  const n=(judgmentGapSeq.get(j.id)||0)+1;
  judgmentGapSeq.set(j.id,n);
  return j.id+'-G'+n;
}
function certaintySelected(j){return JUDGMENT_CERTAINTIES.some(([value])=>value===j.certainty)}
function judgmentGapsComplete(j){
  const gaps=activeJudgmentGaps(j);
  return !needsJudgmentGap(j)||(gaps.length>0&&gaps.every(g=>g.item?.trim()&&g.accept?.trim()));
}
function jDone(j){return Boolean(hasJudgmentText(j)&&j.facts.length&&certaintySelected(j)&&judgmentGapsComplete(j))}
// 自定义诊断与固定的目前诊断共用分期和分型控件，只有固定诊断自动追加核对过的字段。
const diagnosisCategory='诊断、分期、分型';
const fixedJudgmentCategories=['目前诊断','前序治疗','下一治疗阶段'];
function isDiagnosis(j){return j.category===diagnosisCategory||j.category===fixedJudgmentCategories[0]}
const clinicalCategories=[diagnosisCategory,'病灶评估','治疗阶段','疗效评估','耐受性评估','可切除性评估','治疗决策','预后','其他'];
// 首次加载与草稿恢复使用同一约束。不能用行号给已有文字重新分配临床含义。
function assertFixedJudgments(rows){
  if(!Array.isArray(rows)||rows.length<fixedJudgmentCategories.length)throw new Error('临床结论缺少固定三项');
  const ids=new Set();
  for(const [index,row] of rows.entries()){
    if(typeof row?.id!=='string')throw new Error('临床结论编号无效');
    const {id,category,fixed,gaps}=row;
    const n=Number(id.slice(1));
    const validId=Number.isSafeInteger(n)&&id==='J'+String(n).padStart(3,'0')&&!ids.has(id);
    const validRole=index<fixedJudgmentCategories.length?
      n===index+1&&fixed===true&&category===fixedJudgmentCategories[index]:
      n>fixedJudgmentCategories.length&&!Object.hasOwn(row,'fixed')&&(category===''||clinicalCategories.includes(category));
    if(!validId||!validRole||typeof row.text!=='string'||!Array.isArray(row.facts)||!Array.isArray(gaps)||
        gaps.some(g=>typeof g?.id!=='string'||!g.id.startsWith(id+'-G')||!/^J\d+-G[1-9]\d*$/.test(g.id))||
        new Set(gaps.map(g=>g.id)).size!==gaps.length){
      throw new Error('临床结论编号、类别或不确定性说明无效，请核对标注数据');
    }
    ids.add(id);
  }
}
// 预填是待核对的建议。显示与导出共用同一来源检查，浏览空卡不写草稿。
function clinicalSuggestion(key){
  const draft=workbenchCase.clinicalDraft;
  if(!draft||draft.cancer!==state.cancer)return;
  const part=draft[key];
  const sources=part.factIds.map(id=>facts.find(f=>f.id===id));
  const changed=sources.some(f=>!f||f.action==='rejected'||f.action==='corrected'||
    Object.keys(factDrafts.get(f.id)??{}).some(k=>k!=='report_usage'));
  return {...part,sources,changed};
}
function initialClinicalSelection(prefill){
  function rows(key){
    const draft=prefill&&clinicalSuggestion(key);
    return draft&&!draft.changed?structuredClone(draft.rows):[clinicalCodes.blank(key)];
  }
  return {stage:rows('stage'),subtype:rows('subtype')};
}
// 自动填写只读取医生选定的值。原始预填行留在选择框，不能从其中推断未标注的字段。
function diagnosisSuffix(selected){
  if(!selected?.included)return '';
  const known=value=>value&&value!==clinicalCodes.pending;
  function accepted(part,row,i,key){
    return selected.annotated[part][i].includes(key)&&known(row[key]);
  }
  const stages=selected.stage.map((row,i)=>{
    const result=clinicalCodes.blank('stage');
    for(const key of Object.keys(result))if(accepted('stage',row,i,key))result[key]=row[key];
    return result;
  }).filter(row=>[row.t,row.n,row.m,row.group].some(known));
  const specimens=selected.subtype.map((row,i)=>{
    const values=[accepted('subtype',row,i,'pathology')&&row.pathology,
      accepted('subtype',row,i,'molecular')&&'分子分型 '+row.molecular].filter(Boolean);
    if(!values.length)return '';
    const source=accepted('subtype',row,i,'site')?row.site:selected.subtype.length>1?'标本 '+(i+1):'';
    return [source,...values].filter(Boolean).join(' ');
  }).filter(Boolean);
  const stage=stages.length&&clinicalCodes.format('stage',stages);
  const subtype=specimens.join(' / ');
  return [stage,subtype].filter(Boolean).join(' · ');
}
function diagnosisInput(j){
  const selected=j.clinicalByCancer?.[state.cancer];
  const text=j.text??'';
  if(selected?.insertion===null)return text;
  const suffix=diagnosisSuffix(selected);
  if(!suffix)return text;
  const {at,separator}=selected.insertion??{at:text.length,separator:!!text.trim()};
  return text.slice(0,at)+(separator?' · ':'')+suffix+text.slice(at);
}
function editDiagnosis(j,value){
  const selected=j.clinicalByCancer?.[state.cancer];
  const suffix=diagnosisSuffix(selected);
  if(!suffix){j.text=value;return}
  // 允许在自动文字前后继续打字。医生直接改写或删除该段时，以编辑框为准。
  const index=value.lastIndexOf(suffix);
  if(index<0){
    // 改写后正文归医生管理。保留原选项，后续只追加重新标注的字段，避免把删掉的旧值带回来。
    selected.annotated={stage:selected.stage.map(()=>[]),subtype:selected.subtype.map(()=>[])};
    selected.insertion=null;
    j.text=value;
    return;
  }
  const separator=value.slice(0,index).endsWith(' · ');
  const at=separator?index-3:index;
  selected.insertion={at,separator};
  j.text=value.slice(0,at)+value.slice(index+suffix.length);
}
function hasJudgmentText(j){
  return Boolean((j.fixed&&isDiagnosis(j)?diagnosisInput(j):j.text)?.trim());
}
// 分期、分型仅属于诊断。导出明细和显示摘要取自同一份核对记录。
function clinicalFields(j){
  if(!isDiagnosis(j))return {};
  const selected=j.clinicalByCancer?.[state.cancer]??initialClinicalSelection(j.fixed===true);
  const fields={};
  for(const key of ['stage','subtype']){
    const rows=selected[key];
    if(state.cancer&&!clinicalCodes.validRows(rows,clinicalCodes.options(state.cancer)[key])){
      throw new Error(j.id+' 的分期或分型含无效选项，请重新选择');
    }
    fields[key]=clinicalCodes.format(key,rows);
    fields[key+'_records']=rows.map(row=>({...row}));
  }
  if(j.fixed&&selected.included){
    // 保留原始明细（特别是 MX 和不同标本），另标明哪些组已采用，不能以待确认覆盖现值。
    fields.diagnosis_included={stage:!!selected.included.stage,subtype:!!selected.included.subtype};
    fields.text=diagnosisInput(j);
    if(diagnosisSuffix(selected)&&selected.insertion!==null)fields.diagnosis_summary=fields.text;
  }
  return fields;
}
function clinicalText(j){
  if(!isDiagnosis(j))return j.text;
  if(j.fixed)return diagnosisInput(j);
  const fields=clinicalFields(j);
  return [j.text,fields.stage,fields.subtype].filter(s=>s?.trim()).join(' · ');
}
// 行首序号只用于显示，计数和导出按实际填写的内容判断。
function hasMissingInfoContent(g){
  return Boolean(g.item.trim()||g.insufficiency.trim()||g.decisionImpact.trim()||hasBasis(g));
}
function namedMissingInfo(){return state.missingInformation.filter(gap=>gap.item.trim())}
function branchSourceOptions(){
  const sources=namedMissingInfo().map(g=>[g.id,g.id+' · '+g.item.trim()]);
  for(const j of state.judgments){
    for(const gap of activeJudgmentGaps(j)){
      if(gap.item?.trim())sources.push([gap.id,j.id+' · '+gap.item.trim()]);
    }
  }
  return sources;
}
function pathBranchRules(path){
  const items=[
    ...(path.stageLinks||[]),
    ...(path.network?.nodes||[]).flatMap(node=>node.edges),
    ...(path.stages||[]).flatMap(s=>(s.missingLinks||[]).flatMap(l=>l.branches))
  ];
  return items.flatMap(edge=>(edge.groups||[]).flat());
}
function clearBranchSources(ids){
  const removed=new Set(ids);
  for(const path of state.paths)for(const rule of pathBranchRules(path))if(removed.has(rule.field))rule.field='';
}
let missingInfoSeq=maxNumericId(state.missingInformation,/^M([0-9]+)$/);
let judgmentSeq=maxNumericId(state.judgments,/^J([0-9]+)$/);
// 显示序号可随增删重排，方案引用的 M 编号只在真正添加时分配，删除后不复用。
function newMissingInfo(item){
  return {id:'M'+String(++missingInfoSeq).padStart(3,'0'),item,insufficiency:'',decisionImpact:''};
}
function createMissingInfo(item){
  const gap=newMissingInfo(item);
  state.missingInformation.push(gap);
  return gap.id;
}
function createJudgment(){
  const id='J'+String(++judgmentSeq).padStart(3,'0');
  const category=fixedJudgmentCategories[judgmentSeq-1]??'';
  state.judgments.push({id,text:'',category,...(category?{fixed:true}:{}),
    facts:[],basis:{type:'',name:'',location:''},certainty:'',reason:'',gaps:[]});
  return id;
}
// 只有未填写的初始病例允许建卡。已保存的判断及其引用在入库前已按同一规则整理。
if(!state.judgments.length)fixedJudgmentCategories.forEach(()=>createJudgment());
assertFixedJudgments(state.judgments);
for(const j of state.judgments)judgmentGapSeq.set(j.id,maxNumericId(j.gaps,/-G(\d+)$/));
function hasBasis(item){
  return Boolean(item.basis?.type||item.additionalBases?.some(entry=>entry.basis?.type));
}
function hasJudgmentContent(j){
  // 仅浏览预填或增添空行不构成诊断。
  const included=j.clinicalByCancer?.[state.cancer]?.included;
  return j.text?.trim()||(j.fixed?included?.stage||included?.subtype:j.category)||j.facts.length||j.certainty||j.reason?.trim()||hasBasis(j)||
    j.gaps.some(g=>g.item?.trim()||g.accept?.trim())||
    state.plans.some(p=>p.basedOn?.includes(j.id))||
    state.paths.some(p=>p.stages.some(s=>s.basedOn?.includes(j.id)));
}
function linkedGapIds(){
  const ids=new Set(state.paths.flatMap(p=>p.stages.flatMap(s=>(s.missingLinks||[]).map(l=>l.missing_id))));
  for(const p of state.paths)for(const rule of pathBranchRules(p))if(rule.field)ids.add(rule.field);
  return ids;
}
function referencedMissingInfo(){
  const ids=linkedGapIds();
  if(activeGapBranch)ids.add(activeGapBranch.mid);
  return ids;
}
// 整框编辑可能一次增删多项。按稳定编号保留已有依据，确实删掉的事项才清理引用。
function replaceMissingInfo(rows){
  const previous=new Map(state.missingInformation.map(g=>[g.id,g]));
  const retained=rows.filter(row=>row.id).map(row=>row.id);
  if(retained.some(id=>!previous.has(id))||new Set(retained).size!==retained.length)throw new Error('待补充事项编号无效');
  state.missingInformation=rows.map(({id,item,insufficiency,decisionImpact})=>{
    const gap=id?previous.get(id):newMissingInfo(item);
    previous.delete(id);
    return Object.assign(gap,{item,insufficiency,decisionImpact});
  });
  if(!previous.size)return;
  if(previous.has(activeGapBranch?.mid))activeGapBranch=null;
  let detached=0;
  for(const path of state.paths){
    if(!path.stages.some(s=>s.missingLinks?.some(link=>previous.has(link.missing_id))))continue;
    for(const s of path.stages)if(s.missingLinks)s.missingLinks=s.missingLinks.filter(link=>!previous.has(link.missing_id));
    detached+=removeDetachedRelations(path.id);
  }
  clearBranchSources(previous.keys());
  notifyDetachedRelations(detached);
}
function delJ(i){
  const item=state.judgments[i];if(!item||item.fixed)return;
  const id=item.id;
  clearBranchSources(item.gaps.map(g=>g.id));
  judgmentGapSeq.delete(id);
  for(const p of state.plans)p.basedOn=(p.basedOn||[]).filter(ref=>ref!==id);
  eachUseData(owner=>{
    for(const use of Object.values(owner.planUses||{}))if(use.basedOn)use.basedOn=use.basedOn.filter(ref=>ref!==id);
  });
  for(const path of state.paths)for(const stage of path.stages){
    if(stage.basedOn?.includes(id))setStageJudgments(stage,stage.basedOn.filter(ref=>ref!==id));
  }
  state.checklist=state.checklist.filter(ref=>ref!==id);
  state.judgments.splice(i,1);render();
}
function moveJ(i,d){
  const rows=state.judgments,t=i+d;
  if(!rows[i]||!rows[t]||rows[i].fixed||rows[t].fixed)return;
  [rows[i],rows[t]]=[rows[t],rows[i]];
  render();
}
// 新病例由医生选择癌种，未选择时允许手填，不使用其他病例的模板。
const unassignedCancer={scenarios:[],templates:[]};
function cfg(){return state.cancer?CANCER_CFG[state.cancer]:unassignedCancer}
// 同步放化疗也包含药物。摘要、编辑和导出共用此判定，避免遗漏同步用药。
function planIncludesDrugs(p){
  return ['药物治疗','支持治疗'].includes(p.plan_type)||(p.plan_type==='放射治疗'&&p.scenario==='同步放化疗');
}
// 模板来源仅用于展示出处和同一阶段防重，不写入导出。点击建卡和拖入阶段复用同一份构造逻辑。
const planTemplates=new WeakMap();
function planSafetyReference(plan){
  const tpl=planTemplates.get(plan);
  if(!tpl||plan.plan_type!==tpl.type||plan.text!==tpl.name)return '';
  const drugs=tpl.drugs||[];
  if(drugs.length!==plan.drugs.length||drugs.some((d,i)=>d['药物名称']!==plan.drugs[i]['药物名称']||
    (d['给药途径']||'')!==(plan.drugs[i]['给药途径']||'')))return '';
  return tpl.checks.ref;
}
// 改动场景、处方或出处后不沿用模板的可信度提示，也不覆盖医生已经填写的分级。
function needsTemplateReview(plan){
  const tpl=planTemplates.get(plan);
  if(!tpl)return false;
  return !planSafetyReference(plan)||plan.scenario!==tpl.scenario||
    Boolean(tpl.basis&&(plan.basis?.name!==tpl.basis.name||plan.basis?.location!==tpl.basis.location));
}
function createTemplatePlan(tpl){
  const scenario=tpl.scenario;
  if(!scenario){toast('模板未配置治疗场景，无法建卡');return;}
  const id='P'+String(++planSeq).padStart(3,'0');
  // 按方案分类保存参数，切换分类再切回时保留该类的独立记录。
  const p={id,text:tpl.name,plan_type:tpl.type,subtypes:[...tpl.subtypes],subtype_link:tpl.subtype_link,type_confirmed:false,
    details:{[tpl.type]:{...tpl.detail}},drugs:(tpl.drugs||[]).map((d,i)=>({...d,safetyKey:'drug-'+(i+1)})),
    basedOn:[],facts:[],basis:tpl.basis?{...tpl.basis}:{type:'',name:'',location:''},
    intent:'',tier:'',evidence:tpl.evidence||'',
    contra:'',safetyNotes:[],safetyCases:{plan:{baseline:tpl.checks.baseline,monitor:tpl.checks.monitor}},reasoning:'',scenario,
    safetyRules:[]
  };
  state.plans.push(p);
  planTemplates.set(p,tpl);
  return p;
}
function newPlanFromTemplate(tpl){
  const plan=createTemplatePlan(tpl);if(!plan)return;
  const id=plan.id;
  pinnedStageRows.add('card-'+id);render();openPlanCard(id);
  toast('已按模板创建 '+id+' · '+tpl.name);
}
function addBlankPlan(attachToBranch){
  const id='P'+String(++planSeq).padStart(3,'0');
  state.plans.push({id:id,text:'',plan_type:'',subtypes:[],type_confirmed:false,details:{},drugs:[],
    basedOn:[],facts:[],basis:{type:'',name:'',location:''},
    intent:'',tier:'',evidence:'',
    contra:'',safetyNotes:[],safetyCases:{},reasoning:'',
    scenario:state.scenario||cfg().scenarios[0]||'',safetyRules:[]});
  uiOpen['attributes-'+id]=true;
  if(attachToBranch)attachToBranch(id);
  pinnedStageRows.add('card-'+id);render();openPlanCard(id,true);
}
// 本例已经出现的问题独立于路径和方案。只保存引用，改名或删除方案不改变处置记录。
let issueSeq=maxNumericId(state.existingIssues,/^C([0-9]+)$/);
function createExistingIssue(){
  const id='C'+String(++issueSeq).padStart(3,'0');
  state.existingIssues.push({id,problem:'',action:'',management:'',planIds:[]});
  return id;
}
function hasIssueContent(issue){
  return Boolean(issue.problem.trim()||issue.action.trim()||issue.management.trim()||issue.planIds.length);
}
let planSeq=Math.max(0,...state.plans.map(p=>Number(p.id.slice(1))));
function delP(i){
  const id=state.plans[i]?.id;if(!id)return;
  eachUseData(owner=>removeUseData(owner,id));
  if(planView?.id===id)planView=null;
  for(const issue of state.existingIssues)issue.planIds=issue.planIds.filter(pid=>pid!==id);
  if(nodeBranchDraft?.node.edges.some(e=>netNode(e.to)?.plan===id))clearBranchEditState();
  for(const edge of nodeBranchDraft?.node.edges||[])if(edge.extraPlans)edge.extraPlans=edge.extraPlans.filter(pid=>pid!==id);
  if(activeGapBranch)activeGapBranch.branch.plan_ids=activeGapBranch.branch.plan_ids.filter(v=>v!==id);
  for(const p of state.paths){
    for(const st of p.stages){
      st.plans=st.plans.filter(v=>v!==id);
      for(const link of st.missingLinks||[])for(const branch of link.branches){
        branch.plan_ids=branch.plan_ids.filter(v=>v!==id);
      }
    }
    p.relations=p.relations.filter(r=>!planMembers(r).includes(id));
  }
  if(relEditorState&&planMembers(draftRel).includes(id))resetDraftRel();
  for(const s of state.pathway.stages){
    s.plans=(s.plans||[]).filter(v=>v!==id);
    for(const n of s.safetyNotes||[])n.planIds=(n.planIds||[]).filter(v=>v!==id);
  }
  for(const n of state.pathway.network.nodes){
    if(n.plan===id)n.plan='';
    for(const edge of n.edges)if(edge.extraPlans)edge.extraPlans=edge.extraPlans.filter(pid=>pid!==id);
  }
  state.plans.splice(i,1);render();
}

function coveredSafety(p){
 return [...(p.safetyNotes||[]),...state.pathway.stages.flatMap(s=>(s.safetyNotes||[]).filter(n=>s.plans.includes(p.id)&&n.planIds.includes(p.id)).map(n=>({...n,stageName:s.name})))].filter(n=>n.text.trim());
}
function safetyTargets(p){
  const drugs=p.drugs.filter(d=>d['药物名称']?.trim());
  return [['plan','方案 · '+p.id+' '+relationPlanName(p)],...drugs.map(d=>[d.safetyKey,'药物 · '+d['药物名称'].trim()])];
}
// 阶段分支的条件表达式和比较方式下拉框都显示取反后的等价比较符。
const inverseOperator={'等于':'不等于','不等于':'等于','大于':'小于或等于','小于或等于':'大于',
  '小于':'大于或等于','大于或等于':'小于','>':'≤','≤':'>','<':'≥','≥':'<'};
function comparisonOperator(rule){return rule.neg?inverseOperator[rule.op]:rule.op}
/* ---- 单张处方卡 ---- */
// Treatment scene edits belong to the current plan, never the case context or template.
function cardSceneOptions(p){
  const c=cfg();
  return [...new Set([...c.scenarios,...c.templates.map(t=>t.scenario),p.scenario].filter(Boolean))];
}
// 本例推荐等级独立于证据和指南原级别。
const RECOMMENDATION_GRADES=['1A','1B','2A','2B','3'];
function planSummaryMeta(p,fixed=p){
  const tier=p.tier&&'推荐等级 '+p.tier;
  // 与方案详情一致，任意一条具名出处均可用于核对，原模板的复核要求单独判断。
  const named=[p,...p.additionalBases??[]].some(entry=>entry.basis?.name);
  const grade=p.evidence&&(needsTemplateReview(fixed)?'证据等级待复核':!named?'证据出处待核对':'证据 '+p.evidence);
  return [p.plan_type||'待分类',tier,grade].filter(Boolean).join(' · ');
}
