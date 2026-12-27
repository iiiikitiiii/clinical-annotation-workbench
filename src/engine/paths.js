/* 阶段与任务共用原有的引用记录，按原编号保存分支、方案和个体标注。 */
// 将预填的路径接入同一条可编辑记录，保留节点和依据的原编号。
const presetPath=state.pathway;
if(presetPath.stages.length||presetPath.network.nodes.length){
  presetPath.id??='PT000';
  presetPath.name??=presetPath.scenario||state.scenario;
  presetPath.relations??=[];
  state.paths.unshift(presetPath);
}
for(const path of state.paths){
  initializeStageLinks(path);
}

let pathIdSeq=maxNumericId(state.paths,/^PT([0-9]+)$/);
const stageIdSeq=new Map(), relationIdSeq=new Map();
// 固定状态只属于当前工作台会话，重绘时沿用，不进入病例标注或导出。
const pinnedStageRows=new Set();
// 在首次导出快照之前只初始化一次。已有路径（包括示例的决策网络）优先。
let scenarioPath=null;
if(workbenchCase.example===false&&state.scenario&&!state.paths.length){
  setTreatmentScenario(state.scenario);
}
function stageRowId(pid,sid){return 'stage-'+pid+'-'+sid}
function pinPathStage(pid,sid){if(pid&&sid)pinnedStageRows.add(stageRowId(pid,sid))}
function setStageView(row,view){
  clearTimeout(row.stageHoverTimer);
  row.stageHoverTimer=0;
  if(view==='pinned')pinnedStageRows.add(row.id);else pinnedStageRows.delete(row.id);
  if(row.dataset.view===view)return;
  row.dataset.view=view;
  const toggle=row.querySelector('.pz-stage-toggle'),open=view!=='closed';
  toggle.setAttribute('aria-expanded',String(open));
  toggle.setAttribute('aria-pressed',String(view==='pinned'));
  toggle.title=view==='pinned'?'取消固定并收起':'固定展开';
  row.querySelector('.pz-stage-reveal').inert=!open;
}
let deferredStageLane=null,stageScrollTimer=0;
function settleStagePreviews(anchor){
  const lane=anchor.closest('[data-review-list]'),closing=[];
  let room=window.scrollY;
  let closingAbove=false;
  deferredStageLane=null;
  for(const other of lane.querySelectorAll('[data-review-row][data-view="peek"]')){
    if(other===anchor)continue;
    if(other.compareDocumentPosition(anchor)&Node.DOCUMENT_POSITION_FOLLOWING){
      const height=other.querySelector('.pz-stage-reveal').getBoundingClientRect().height;
      // 页首没有足够滚动距离时先保留上方内容，避免抽走鼠标正在指向的标题。
      if(height>room+0.5){deferredStageLane=lane;continue}
      room-=height;
      closingAbove=true;
    }
    closing.push(other);
  }
  // 先量完旧行再统一收起；只有标题上方确有变化时才校正滚动位置。
  const top=closingAbove?anchor.getBoundingClientRect().top:0;
  for(const row of closing)setStageView(row,'closed');
  if(closingAbove){
    const shift=anchor.getBoundingClientRect().top-top;
    if(Math.abs(shift)>.5)window.scrollBy({top:shift,behavior:'instant'});
  }
}
let stageHoverTarget=null,stagePointerX,stagePointerY,stageIntentX,stageIntentY;
function exitStageHover(row){
  clearTimeout(row.stageHoverTimer);row.stageHoverTimer=0;
  if(stageHoverTarget===row)stageHoverTarget=null;
}
window.addEventListener('scroll',()=>{
  if(stageHoverTarget?.stageHoverTimer)exitStageHover(stageHoverTarget);
  if(!deferredStageLane)return;
  clearTimeout(stageScrollTimer);
  stageScrollTimer=setTimeout(()=>{
    const anchor=deferredStageLane?.querySelector('[data-review-row]:hover,.pz-stage-add:hover');
    if(anchor?.isConnected)settleStagePreviews(anchor);
    else deferredStageLane=null;
  },120);
},{passive:true});
function leaveStageLane(lane,event){
  if(event.pointerType==='touch')return;
  clearTimeout(stageScrollTimer);
  stagePointerX=undefined;stagePointerY=undefined;
  deferredStageLane=null;
  lane.querySelectorAll('[data-review-row][data-view="peek"]').forEach(row=>setStageView(row,'closed'));
}
function hoverPathStage(row,event){
  if(event.target.closest('.phase-number,.stage-remove,[data-plan-picker-host]')||row.querySelector('.plan-drop-choices')){exitStageHover(row);return}
  if(event.pointerType==='touch'||event.buttons)return;
  const x=event.clientX,y=event.clientY;
  if(x===stagePointerX&&y===stagePointerY)return;
  stagePointerX=x;stagePointerY=y;
  // 快速掠过连续标题时等待指针停稳；同一行内的细微抖动不重置计时。
  if(stageHoverTarget===row&&(!row.stageHoverTimer||Math.abs(x-stageIntentX)+Math.abs(y-stageIntentY)<6))return;
  if(stageHoverTarget)exitStageHover(stageHoverTarget);
  stageHoverTarget=row;stageIntentX=x;stageIntentY=y;
  row.stageHoverTimer=setTimeout(()=>{
    row.stageHoverTimer=0;
    if(!row.isConnected||!row.matches(':hover')||row.querySelector('.plan-drop-choices')||document.body.classList.contains('dragging-plan'))return;
    settleStagePreviews(row);
    if(row.hasAttribute('data-review-row')&&!pinnedStageRows.has(row.id))setStageView(row,'peek');
  },65);
}
function clickPathStage(row,event){
  if(event.target.closest('[data-inline-plan],.stage-advanced,[data-stage-plan-rels]'))return;
  if(event.target.closest('[data-plan-picker-host],[data-stage-relation-editor],.stage-branch-picker,[data-branch-editor],[data-gap-editor],[data-rel-form]'))return;
  const control=event.target.closest('button,input,select,textarea,label,summary,a,[contenteditable]');
  if(control&&!control.matches('.pz-stage-toggle'))return;
  settleStagePreviews(row);
  setStageView(row,pinnedStageRows.has(row.id)?'closed':'pinned');
}
function pathNextId(){return 'PT'+String(++pathIdSeq).padStart(3,'0')}
function pathLocalSeq(map,path,rows,pattern){
  const n=1+Math.max(map.get(path.id)||0,maxNumericId(rows,pattern));
  map.set(path.id,n);return n;
}
function relNextId(p){
  return 'RL'+String(pathLocalSeq(relationIdSeq,p,p.relations||[],/^RL([0-9]+)$/)).padStart(3,'0');
}
// 新建阶段直接进入填写状态，编辑状态不写入病例数据。
function newEmptyStage(pid,n){
  const stage={id:pid+'-S'+n,name:'阶段 '+n,plans:[],gap:''};
  pinPathStage(pid,stage.id);
  return stage;
}
function pathFromTemplate(t,id=pathNextId()){
  const path={id,name:t.name,scenario:t.scenario||state.scenario,stages:t.stages.map((n,j)=>({id:id+'-S'+(j+1),name:n,plans:[],gap:''})),relations:[]};
  initializeStageLinks(path);
  return path;
}
function treatmentTemplate(value){
  if(!value)return;
  const templates=PATH_TPL[state.cancer]||[];
  return templates.find(t=>t.scenario===value||t.name===value);
}
// 无唯一对应场景的旧模板由医生在空列表中选择，不根据癌种猜测具体治疗方向。
function startTreatmentTemplate(index){
  const template=PATH_TPL[state.cancer]?.[index];
  if(!template||state.paths.some(p=>p.stages.length))return;
  setTreatmentScenario(template.scenario||state.scenario,template);
  uiOpen.pathZone=true;
  render();
}
function setTreatmentScenario(value,template=treatmentTemplate(value)){
  state.scenario=value;
  const current=state.paths[0];
  // 仅替换本会话自动生成、从未改动的单条提纲。手建路径和未提交的关系草稿都保留。
  if(current&&!state.paths.some(p=>p.stages.length)&&template){
    const next=pathFromTemplate(template,current.id);
    current.name=next.name;current.scenario=next.scenario;
    current.stages=next.stages;current.stageLinks=next.stageLinks;
    delete state.treatmentStages;
    scenarioPath={path:current,snapshot:JSON.stringify(current)};
    return;
  }
  if(current){
    if(state.treatmentStages?.length||state.paths.length!==1||current!==scenarioPath?.path||JSON.stringify(current)!==scenarioPath.snapshot||
        current.stages.some(s=>stageRelationDrafts.has(s))||relEditorState||activeStageBranchPicker||activeGapBranch){
      if(template&&!workbenchCase.example)toast('已切换病例场景，保留已编辑的治疗阶段');
      return;
    }
    for(const s of current.stages)pinnedStageRows.delete(stageRowId(current.id,s.id));
    state.paths.length=0;
    state.activePath='';
    scenarioPath=null;
  }
  if(!template)return;
  delete state.treatmentStages;
  const path=pathFromTemplate(template,current?.id);
  scenarioPath={path,snapshot:JSON.stringify(path)};
  state.paths.push(path);
  state.activePath=path.id;
}
function pathStageSetName(pid,sid,v){
  const st=gapStage(pid,sid);if(!st)return;
  st.name=v;
  const row=document.getElementById(stageRowId(pid,sid));
  row.querySelector('.pz-stage-title').textContent=v||'未命名阶段';
  row.querySelector('.stage-remove').setAttribute('aria-label','删除阶段 '+(v||sid));
  const location=treatmentLocation(pid,sid);
  row.closest('.pz-lane').querySelectorAll('[data-linked-stage]').forEach(link=>{
    if(link.dataset.linkedStage===sid&&link.closest('[data-route-path]')?.dataset.routePath===pid){
      link.textContent=link.tagName==='OPTION'?location.label:v||sid;
    }
  });
}
function pathStageDel(pid,sid){
  const place=treatmentLocation(pid,sid);
  if(place)removeTreatmentStage(place.phase.id);
}
// 治疗任务只保存一份结论编号列表，导出时投影首条依据。
function setStageJudgments(stage,ids){
  const next=[...new Set(ids)];
  if(next.length)stage.basedOn=next;else delete stage.basedOn;
}
function changeStageJudgment(pid,sid,id,remove=false){
  const stage=gapStage(pid,sid);
  if(!stage||!id)return;
  const linked=stage.basedOn||[];
  if(remove){
    if(!linked.includes(id))return;
    setStageJudgments(stage,linked.filter(ref=>ref!==id));
  }else{
    if(linked.includes(id))return;
    if(!state.judgments.some(j=>j.id===id&&hasJudgmentText(j))){
      toast('请先在第 2 步填写这条临床结论。');return;
    }
    setStageJudgments(stage,[...linked,id]);
  }
  pinPathStage(pid,sid);
  render();
  const row=document.getElementById(stageRowId(pid,sid));
  (row?.querySelector('[data-stage-judgment-picker]')||row?.querySelector('[data-stage-judgment-open]'))?.focus({preventScroll:true});
}
function stageJudgmentField(path,stage){
  const linked=stage.basedOn||[],args=`'${path.id}','${stage.id}'`;
  const refs=linked.map(id=>{
    const j=state.judgments.find(item=>item.id===id);
    const text=j?(hasJudgmentText(j)?clinicalText(j):'待补充临床结论'):'结论已不可用';
    const label=esc(id+' · '+text);
    return `<span class="pz-ref stage-judgment" data-stage-judgment="${esc(id)}">
      <button type="button" class="pz-ref-open" data-stage-judgment-open title="${label}" ${j?'':'disabled'} onclick="pinPathStage(${args});jumpTo(2,this.parentElement.dataset.stageJudgment)"><span>${label}</span>${j?'<span aria-hidden="true">↗</span>':''}</button>
      <button type="button" class="pz-unlink" title="解除关联" aria-label="解除临床结论 ${esc(id)}" onclick="changeStageJudgment(${args},this.parentElement.dataset.stageJudgment,true)">×</button>
    </span>`;
  }).join('');
  const options=state.judgments.filter(j=>hasJudgmentText(j)&&!linked.includes(j.id)).map(j=>
    `<option value="${esc(j.id)}">${esc(j.id+' · '+clinicalText(j))}</option>`).join('');
  const picker=options?`<select class="sel" data-stage-judgment-picker aria-label="关联临床结论" onchange="changeStageJudgment(${args},this.value)">
    <option value="">＋ 关联临床结论</option>${options}</select>`:linked.length?'':`<button type="button" class="mini-btn" onclick="pinPathStage(${args});jumpTo(2,state.judgments[0]?.id)">去第 2 步填写临床结论 ↗</button>`;
  return `<div class="pz-stage-field stage-judgments"><span>阶段依据</span><div class="pz-refs">${refs}${picker}</div></div>`;
}
function pathStageAddRef(pid,sid,option){
  if(!option?.dataset.planOption)return;
  attachStagePlan(pid,sid,{planId:option.dataset.planOption},option.parentElement.dataset.planDestination);
}
function stageRefPicker(path,stage,route){
  const branches=stage.decisionMode==='方案明确'?[]:route.branches.get(stage.id);
  const direct=state.plans.filter(p=>!route.planIds.get(stage.id)?.has(p.id)).map(p=>planSelectOption(p)).join('');
  const grouped=branches.map(target=>{
    const available=state.plans.filter(p=>!target.ids.includes(p.id));
    const label=(target.draft?'正在编辑 · ':'')+target.label;
    const items=available.map(p=>planSelectOption(p,'',target.key+'/')).join('');
    return items?`<optgroup data-plan-destination="${esc(target.key)}" label="${esc(label)}">${items}</optgroup>`:'';
  }).join('');
  // 新建和引用共用一行。没有可选卡片时仍可直接建卡并关联本阶段。
  const create=`<button type="button" class="mini-btn" data-create-stage-plan onclick="createStagePlan('${path.id}','${stage.id}')">＋ 新建并关联方案</button>`;
  if(!direct&&!grouped)return create;
  const whole=grouped&&direct?`<optgroup label="整个阶段">${direct}</optgroup>`:direct;
  return `<select class="sel" data-stage-ref-picker aria-label="引用方案卡" onchange="pathStageAddRef('${path.id}','${stage.id}',this.selectedOptions[0])"><option value="">+ 引用方案卡</option>${whole}${grouped}</select>${create}`;
}
// 缺失项编号和结果编号共同定位一条分支。不同缺失项均可从 B1 开始，不能只按行号或条件文字定位。
const gapPlanKey=(mid,oid)=>'gap:'+mid+':'+oid;
const nodePlanKey=(nid,index)=>'node:'+nid+':'+index;
function stagePlanBranches(path,stage,savedOnly=false){
  const targets=[];
  const edit=!savedOnly&&activeGapBranch?.pid===path.id&&activeGapBranch.sid===stage.id?activeGapBranch:null;
  function addGap(mid,branch,draft){
    const gap=state.missingInformation.find(item=>item.id===mid);
    if(!gap)return;
    const condition=branch.condition?.trim()||'待填写条件';
    targets.push({key:gapPlanKey(mid,branch.outcome_id),label:[mid,gap.item.trim()].filter(Boolean).join(' · ')+' → '+condition,
      ids:branch.plan_ids,draft,branch});
  }
  for(const link of stage.missingLinks||[]){
    for(const branch of link.branches){
      const draft=edit&&link.missing_id===edit.mid&&branch.outcome_id===edit.oid;
      addGap(link.missing_id,draft?edit.branch:branch,Boolean(draft));
    }
  }
  if(edit?.isNew)addGap(edit.mid,edit.branch,true);
  // 跨阶段的条件连接由阶段关系控制，不把后续阶段改为方案节点。
  if(path===state.pathway)for(const saved of path.network?.nodes||[]){
    if(saved.stage!==stage.id||saved.type!=='决策点')continue;
    const draft=!savedOnly&&editingBranchNode===saved.id;
    const node=draft?nodeBranchDraft.node:saved;
    node.edges.forEach((edge,index)=>{
      if(edge.type!=='条件分支')return;
      const target=savedOnly?path.network.nodes.find(n=>n.id===edge.to):netNode(edge.to);
      if(target&&(target.stage!==stage.id||target.type!=='具体方案'))return;
      if(!target?.plan&&!draft)return;
      const label=netGuard(edge)?netFriendlyGuard(edge):'分支 '+(index+1)+' · 待填写条件';
      targets.push({key:nodePlanKey(node.id,index),label,ids:[target?.plan,...(edge.extraPlans||[])].filter(Boolean),
        draft,branch:edge,nodeId:node.id,index});
    });
  }
  return targets;
}
// 分支尚未保存时先展示模板名。完成校验后才建卡，取消或保存失败不会留下未关联的方案卡。
const branchTemplates=new WeakMap();
function queuedTemplates(branch){return branchTemplates.get(branch)||[]}
function canCommitTemplates(branch){
  return queuedTemplates(branch).every(t=>cfg().templates.includes(t)&&t.scenario);
}
function commitBranchTemplates(branch,attach){
  for(const tpl of queuedTemplates(branch))attach(createTemplatePlan(tpl).id);
  branchTemplates.delete(branch);
}
function removeQueuedTemplate(pid,sid,key,index){
  const path=state.paths.find(p=>p.id===pid),stage=path?.stages.find(s=>s.id===sid);
  const target=stage&&stagePlanBranches(path,stage).find(t=>t.key===key&&t.draft);
  if(!target)return;
  queuedTemplates(target.branch).splice(index,1);
  render();
}
function queuedTemplateHTML(pid,sid,key,branch){
  return queuedTemplates(branch).map((tpl,i)=>`<span class="pz-ref pending-template">${esc(tpl.name)} · 保存时建卡<button type="button" class="pz-unlink" aria-label="移除待建模板 ${esc(tpl.name)}" onclick="removeQueuedTemplate('${pid}','${sid}','${key}',${i})">×</button></span>`).join('');
}
function attachStagePlan(pid,sid,source,branchKey=''){
  const path=state.paths.find(p=>p.id===pid);
  const stage=path?.stages.find(s=>s.id===sid);
  if(!stage){toast('未找到目标阶段，请重新选择');return;}
  if(stage.decisionMode==='方向未定'){toast('方向未定，先关联待评估项');return;}
  if(stage.decisionMode==='条件分支'&&!branchKey){toast('请先添加分支，按评估结果关联方案');return;}
  if(stage.decisionMode==='方案明确'&&branchKey){toast('方案已明确，请直接关联');return;}
  const target=branchKey&&stagePlanBranches(path,stage).find(t=>t.key===branchKey);
  if(branchKey&&!target){toast('分支已变动，请重新选择');return;}
  // 同一方案可在不同结果下复用。仅对本次选中的分支去重，不写入阶段的直接方案列表。
  const ids=target?new Set(target.ids):stagePlanIds(path).get(sid);
  const scope=target?'该分支':'本阶段';
  let plan;
  if(source.template){
    const template=source.template;
    if(!cfg().templates.includes(template)||!template.scenario){toast('该模板已不属于当前癌种或缺少场景');return;}
    if((target&&queuedTemplates(target.branch).includes(template))||
       state.plans.some(p=>ids.has(p.id)&&planTemplates.get(p)===template&&p.text===template.name)){
      toast(scope+'已有该模板的方案');return;
    }
    if(target?.draft){
      branchTemplates.set(target.branch,[...queuedTemplates(target.branch),template]);
      render();toast('已加入分支草稿，保存分支时建卡');return;
    }
    plan=createTemplatePlan(template);
    if(!plan)return;
  }else{
    plan=state.plans.find(p=>p.id===source.planId);
    if(!plan){toast('该方案已删除');return;}
    if(ids.has(plan.id)){toast(scope+'已引用该方案');return;}
  }
  if(target){
    if(target.nodeId)attachNodePlan(target.nodeId,target.index,plan.id);
    else target.branch.plan_ids.push(plan.id);
    pinPathStage(pid,sid);
  }else stage.plans.push(plan.id);
  render();
  toast((target?.draft?'已加入分支草稿，请保存分支':(source.template?'已新建并关联 ':'已关联 ')+plan.id+' · '+(target?target.label:stage.name)));
}
function pathStageDelRef(pid,sid,planId){
  const stage=gapStage(pid,sid);if(!stage)return;
  if(stage.planUses?.[planId]&&!confirm('解除后会移除此处的本例补充，方案固定属性和其他位置的标注将保留。确定解除？'))return;
  stage.plans=stage.plans.filter(id=>id!==planId);
  const detached=removeDetachedRelations(pid);
  render();notifyDetachedRelations(detached);
}
/* 方案下拉选项（按当前路径阶段分组，可排除指定方案） */
function planSelectOpts(sel,path=null,route=null,excludeId=''){
  const list=excludeId?state.plans.filter(x=>x.id!==excludeId):state.plans;
  const groups=groupPlansByPathStage(path,route,list);
  if(groups.length<=1)return (groups[0]?.plans||list).map(x=>planSelectOption(x,sel)).join('');
  return groups.map(g=>`<optgroup label="${esc(g.label)}">${g.plans.map(x=>planSelectOption(x,sel)).join('')}</optgroup>`).join('');
}
function planSelectOption(p,sel,prefix=''){
  return `<option value="${esc(prefix+p.id)}" data-plan-option="${p.id}" ${sel===p.id?'selected':''}>${p.id} · ${esc(stagePlanName(p.id,p))}</option>`;
}
// 第二页提供资料缺口，分支条件（结构化条件组）和方案绑定由引用它的路径阶段独立保存。
// 仅编辑副本。正式条件、方案引用和分支编号在保存成功后才写入路径。
let activeGapBranch=null;
function gapBranchDraft(pid,sid,mid,oid){
  const edit=activeGapBranch;
  return edit&&edit.pid===pid&&edit.sid===sid&&edit.mid===mid&&edit.oid===oid?edit.branch:null;
}
function ensureGapBranchGroups(b,mid){
  if(Array.isArray(b.groups)&&b.groups.length&&b.groups.every(g=>Array.isArray(g)&&g.length))return b.groups;
  b.groups=[[{field:mid||'field:评估结论',op:'等于',value:String(b.condition||'').trim(),neg:false}]];
  return b.groups;
}
function gapBranchRuleLabel(r,mid){
  const val=String(r.value||'').trim();
  const op=comparisonOperator(r);
  const isSameSimple=r.field===mid&&op==='等于';
  if(isSameSimple)return val;
  const src=netSourceLabel(r.field,true)||'所选指标';
  const opText=op==='等于'?'为':op==='不等于'?'不为':op;
  return `${src} ${opText} ${val}`;
}
function gapBranchConditionText(b,mid){
  const groups=b.groups||[];
  const validGroups=groups.map(g=>g.filter(r=>netRuleValid(r))).filter(g=>g.length);
  if(!validGroups.length)return '';
  if(validGroups.length===1&&validGroups[0].length===1){
    return gapBranchRuleLabel(validGroups[0][0],mid);
  }
  return netCommonCondition(validGroups,r=>gapBranchRuleLabel(r,mid));
}
function gapBranchRulesValid(b){
  const groups=b.groups||[];
  return groups.length>0&&groups.every(g=>g.length>0&&g.every(r=>netRuleValid(r)));
}
// M 编号已确定评估对象。含其他来源、比较方式或多条规则时展示完整编辑器。
function isAssessmentResult(branch,mid){
  const rule=branch.groups?.[0]?.[0];
  return isSimpleBranchCondition(branch)&&rule?.field===mid&&rule.op==='等于';
}
function gapCondSourceControls(pid,sid,mid,oid,g,k,rule,gaps){
  const args=`'${pid}','${sid}','${mid}','${oid}',${g},${k}`,field=rule.field||'';
  const custom=field.startsWith('field:')&&!NET_AXES.includes(field.slice(6));
  if(netSourceModes.get(rule)??custom){
    return `<input class="inp" aria-label="手动输入条件来源" placeholder="输入条件来源" value="${esc(netSourceLabel(field))}" oninput="gapCondSet(${args},'field',this.value.trim()?'field:'+this.value.trim():'')"><button type="button" class="mini-btn" aria-label="返回条件来源下拉框" onclick="switchGapSourceMode(${args},this,false)">从列表选</button>`;
  }
  const axes=NET_AXES.map(label=>['field:'+label,label]);
  const options=rows=>rows.map(([value,label])=>`<option value="${esc(value)}" ${value===field?'selected':''}>${esc(label)}</option>`).join('');
  const known=axes.concat(gaps).some(([value])=>value===field);
  const prompt=field?(netSourceLabel(field)||field+'（来源不可用）'):'选择来源或手动输入';
  return `<select class="sel" aria-label="条件来源" onchange="if(this.value==='__manual')switchGapSourceMode(${args},this,true);else gapCondSet(${args},'field',this.value)">
    ${known?'':`<option hidden disabled selected value="${esc(field)}">${esc(prompt)}</option>`}
    ${gaps.length?`<optgroup label="已记录的缺失项">${options(gaps)}</optgroup>`:''}
    <optgroup label="通用指标">${options(axes)}</optgroup><option value="__manual">手动输入…</option></select>`;
}
function switchGapSourceMode(pid,sid,mid,oid,g,k,control,manual){
  const b=gapBranchDraft(pid,sid,mid,oid);
  const rule=b?.groups?.[g]?.[k],box=control.closest('.net-source');
  if(!rule||!box)return;
  netSourceModes.set(rule,manual);
  box.innerHTML=gapCondSourceControls(pid,sid,mid,oid,g,k,rule,branchSourceOptions());
  const field=box.querySelector(manual?'input':'select');
  field.focus();
  if(manual)field.select();
}
function gapCondEdit(pid,sid,mid,oid,g,k){
  const b=gapBranchDraft(pid,sid,mid,oid);
  if(!b)return;
  const groups=ensureGapBranchGroups(b,mid);
  const blank=()=>({field:mid||'field:评估结论',op:'等于',value:'',neg:false});
  if(g===-1)groups.push([blank()]);
  else if(k===-1)groups[g].push(blank());
  else if(k===-2&&groups.length>1)groups.splice(g,1);
  else if(k>=0&&groups[g].length>1)groups[g].splice(k,1);
  b.condition=gapBranchConditionText(b,mid);
  activeGapBranch.error='';
  render();
}
function gapCondSet(pid,sid,mid,oid,g,k,key,v){
  const b=gapBranchDraft(pid,sid,mid,oid);
  const rule=b?.groups?.[g]?.[k];
  if(!rule||(key==='field'&&v&&!v.startsWith('field:')&&!branchSourceOptions().some(([id])=>id===v)))return;
  if(!['field','op','value'].includes(key))return;
  if(key==='op')rule.neg=false;
  rule[key]=v;
  b.condition=gapBranchConditionText(b,mid);
  if(activeGapBranch.error){
    activeGapBranch.error='';
    const errEl=document.querySelector('[data-gap-editor] [data-branch-error]');
    if(errEl)errEl.textContent='';
  }
  const preview=document.querySelector('[data-gap-cond-preview]');
  if(preview)preview.textContent=b.condition||'条件尚未填写完整';
}
function gapConditionUI(pid,sid,mid,b){
  const groups=ensureGapBranchGroups(b,mid),gaps=branchSourceOptions();
  const args=`'${pid}','${sid}','${mid}','${b.outcome_id}'`;
  // 单组时把「且」「或」放在一起。多组时将「且」留在所属组，避免误加到其他组。
  const addRule=a=>`<button type="button" class="mini-btn" onclick="gapCondEdit(${args},${a},-1)">＋ 条件（且）</button>`;
  return `${groups.map((g,a)=>`<div class="net-cond-group">
   ${groups.length>1?`<div class="path-bar"><b>${a?'或 · ':''}条件组 ${a+1}</b>${addRule(a)}<button type="button" class="mini-btn danger" onclick="gapCondEdit(${args},${a},-2)">移除本组</button></div>`:''}
   ${g.map((r,k)=>`<div class="net-rule" data-net-rule="${a}-${k}">
    <div class="net-source">${gapCondSourceControls(pid,sid,mid,b.outcome_id,a,k,r,gaps)}</div>
    <select aria-label="判断方式" class="sel" onchange="gapCondSet(${args},${a},${k},'op',this.value)">${pathOptions(NET_OPS,comparisonOperator(r))}</select>
    <input aria-label="实际结果值" class="inp" data-gap-cond-value value="${esc(r.value)}" placeholder="实际结果值" oninput="gapCondSet(${args},${a},${k},'value',this.value)">
    ${g.length>1?`<button type="button" class="mini-btn danger" onclick="gapCondEdit(${args},${a},${k})">移除此条件</button>`:''}</div>`).join('')}
  </div>`).join('')}
  <div class="branch-condition-tools">
    ${groups.length===1?addRule(0):''}
    <button type="button" class="mini-btn" onclick="gapCondEdit(${args},-1,0)">＋ 条件组（或）</button>
    <span class="hint">同组条件需同时满足，组间满足任一组即可。只填写已获得的结果。</span>
  </div>`;
}
function stageDecisions(stage){
  return (stage.missingLinks||[]).map(({missing_id,branches})=>({
    missing_id,branches:branches.map(({outcome_id,condition,groups,plan_ids,planUses})=>({
      outcome_id,condition,plan_uses:annotationPlanUses({planUses}),
      ...(groups?.length&&annotationConditions(groups)?{conditions:annotationConditions(groups)}:{}),
      plan_ids:[...plan_ids]
    }))
  }));
}
function gapStage(pid,sid){return state.paths.find(p=>p.id===pid)?.stages.find(s=>s.id===sid)}
function stageGapLink(pid,sid,mid){return gapStage(pid,sid)?.missingLinks?.find(l=>l.missing_id===mid)}
// 医生逐阶段选择。改选只调整录入入口，不用已有方案、分支数量推断，也不清空已有记录。
const stageDecisionModes=[
  ['方向未定','方向未定，先评估'],
  ['条件分支','方向明确，按条件分支'],
  ['方案明确','方案明确，直接关联']
];
function setStageDecision(pid,sid,mode){
  const stage=gapStage(pid,sid);
  if(!stage||mode&&!stageDecisionModes.some(([value])=>value===mode))return;
  if(mode)stage.decisionMode=mode;else delete stage.decisionMode;
  const picker=activeStageBranchPicker;
  if(picker?.pid===pid&&picker.sid===sid){
    if(!picker.item?.trim())activeStageBranchPicker=null;
    else if(mode!=='方案明确')picker.assessment=mode==='方向未定';
  }
  pinPathStage(pid,sid);
  render();
  const group=document.getElementById(stageRowId(pid,sid))?.querySelector('.stage-decision');
  (group?.querySelector('input:checked')||group?.querySelector('input'))?.focus({preventScroll:true});
}
function stageDecisionField(path,stage){
  const args=`'${path.id}','${stage.id}'`,key=stageRowId(path.id,stage.id);
  const options=stageDecisionModes.map(([value,label])=>`<label>
    <input type="radio" name="decision-${key}" value="${value}" ${stage.decisionMode===value?'checked':''}
      onchange="setStageDecision(${args},this.value)">${label}</label>`).join('');
  return `<div class="pz-stage-field stage-decision" role="radiogroup" aria-label="决策情况">
    <span>决策情况</span>${options}
    ${stage.decisionMode?`<button type="button" class="mini-btn" aria-label="清除决策情况" onclick="setStageDecision(${args},'')">清除</button>`:''}
  </div>`;
}
function createStagePlan(pid,sid){
  const stage=gapStage(pid,sid);if(!stage)return;
  pinPathStage(pid,sid);
  addBlankPlan(id=>stage.plans.push(id));
}
// 仅待评估时可单独关联 M 事项。稍后添加分支仍复用同一条引用。
function linkAssessment(pid,sid,mid){
  const stage=gapStage(pid,sid);
  if(!stage||!namedMissingInfo().some(g=>g.id===mid)){toast('请选择已填写名称的待补充事项');return;}
  if(!stageGapLink(pid,sid,mid))(stage.missingLinks??=[]).push({missing_id:mid,branches:[],seq:0,assessment:true});
  activeStageBranchPicker=null;
  pinPathStage(pid,sid);
  render();
  document.getElementById('decision-'+pid+'-'+sid+'-'+mid)?.focus({preventScroll:true});
}
function openStageBranchPicker(pid,sid){
  const p=state.paths.find(x=>x.id===pid),st=gapStage(pid,sid);
  if(!p||!st)return;
  if(activeStageBranchPicker?.pid===pid&&activeStageBranchPicker?.sid===sid){
    activeStageBranchPicker=null;render();return;
  }
  if(!canStartDecisionEdit())return;
  clearBranchEditState();activeGapBranch=null;
  stageRelationDrafts.delete(st);
  activeStageBranchPicker={pid,sid,assessment:st.decisionMode==='方向未定'};
  pinPathStage(pid,sid);render();
  document.getElementById('stage-branch-picker-'+pid+'-'+sid)?.querySelector('select,input,button')?.focus({preventScroll:true});
}
function openStageRelations(pid,sid,targetId){
  if(!canStartDecisionEdit())return;
  if(editingBranchNode)cancelNodeBranches(editingBranchNode);
  if(activeGapBranch)closeGapBranch(false,true);
  activeStageBranchPicker=null;
  startStageRelationEdit(pid,sid,targetId);
}
function closeStageBranchPicker(){
  activeStageBranchPicker=null;render();
}
function quickCreateMissingInfoBranch(pid,sid){
  const input=document.getElementById('stage-quick-gap-'+pid+'-'+sid);
  const item=(input?.value||'').trim();
  if(!item){toast('请填写待补充事项');input?.focus();return;}
  const id=createMissingInfo(item);
  useStageItem(pid,sid,id);
}
function useStageItem(pid,sid,mid){
  if(!mid){toast('请先选择一条待补充事项');return;}
  if(activeStageBranchPicker?.assessment)linkAssessment(pid,sid,mid);
  else linkStageGap(pid,sid,mid);
}
function stageBranchPickerHTML(p,st){
  if(activeStageBranchPicker?.pid!==p.id||activeStageBranchPicker?.sid!==st.id)return '';
  const assessment=activeStageBranchPicker.assessment;
  const title=assessment?'在此处添加待评估项':'在此处添加条件分支';
  const gaps=namedMissingInfo().filter(g=>!assessment||!stageGapLink(p.id,st.id,g.id));
  const key=p.id+'-'+st.id;
  const gapSelect=gaps.length?`<div class="stage-branch-row">
    <select class="sel" id="stage-gap-select-${key}" aria-label="选择第 2 步待补充事项">
      <option value="">选择已记录的待补充事项…</option>
      ${gaps.map(g=>`<option value="${esc(g.id)}">${esc(g.id+' · '+g.item)}</option>`).join('')}
    </select>
    <button type="button" class="mini-btn" onclick="useStageItem('${p.id}','${st.id}',document.getElementById('stage-gap-select-${key}').value)">${assessment?'关联待评估项':'按此事项添加分支'}</button>
  </div>`:'<div class="hint">暂无可关联的待补充事项，可在下方新建或前往第 2 步填写。</div>';
  return `<section class="stage-branch-picker" id="stage-branch-picker-${key}" aria-label="${title}">
    <div class="path-bar"><b>${title}</b><button type="button" class="mini-btn" onclick="closeStageBranchPicker()">取消</button></div>
    <div class="stage-branch-group">
      <div class="path-bar"><b>引用第 2 步的待补充事项</b><button type="button" class="mini-btn" onclick="jumpTo(2,'pending')">去第 2 步填写待补充事项 ↗</button></div>
      ${gapSelect}
      <div class="stage-branch-row">
        <input class="inp" id="stage-quick-gap-${key}" aria-label="新待补充事项名称" value="${esc(activeStageBranchPicker.item)}" oninput="activeStageBranchPicker.item=this.value" placeholder="或新建事项，同步至第 2 步">
        <button type="button" class="mini-btn" onclick="quickCreateMissingInfoBranch('${p.id}','${st.id}')">${assessment?'新建并关联待评估项':'新建待补充事项并设分支'}</button>
      </div>
    </div>
  </section>`;
}
function linkStageGap(pid,sid,mid,condition){
  openGapBranch(pid,sid,mid,undefined,condition);
}
function openGapBranch(pid,sid,mid,oid,condition=''){
  if(!canStartDecisionEdit())return;
  if(!gapStage(pid,sid)||!state.missingInformation.some(g=>g.id===mid))return;
  const link=stageGapLink(pid,sid,mid);
  const saved=link?.branches.find(b=>b.outcome_id===oid);
  if(oid&&!saved)return;
  const next=1+Math.max(link?.seq||0,...(link?.branches||[]).map(b=>Number(b.outcome_id.slice(1))||0));
  const branch=saved?structuredClone(saved):{outcome_id:'B'+next,condition,plan_ids:[]};
  ensureGapBranchGroups(branch,mid);
  activeGapBranch={pid,sid,mid,oid:branch.outcome_id,branch,isNew:!saved,initial:JSON.stringify(branch),error:''};
  activeStageBranchPicker=null;clearBranchEditState();resetDraftRel();uiOpen.pathZone=true;state.activePath=pid;
  pinPathStage(pid,sid);
  render();document.querySelector('[data-gap-editor] [data-gap-cond-value]')?.focus();
}
function closeGapBranch(remove=false,cancel=false){
  if(!activeGapBranch)return;
  const {pid,sid,mid,oid,branch,isNew}=activeGapBranch;
  if(remove)return removeGapBranch(pid,sid,mid,oid);
  if(!cancel){
    const stage=gapStage(pid,sid);
    let link=stageGapLink(pid,sid,mid);
    const index=link?.branches.findIndex(b=>b.outcome_id===oid)??-1;
    if(!stage||!state.missingInformation.some(g=>g.id===mid)||(isNew?index!==-1:index===-1)){
      toast('分支来源已变动，请重新打开分支');return;
    }
    if(!gapBranchRulesValid(branch)){
      const waiting=branch.groups.flat().some(r=>isWaitingForResult(r?.value));
      activeGapBranch.error=waiting?'请填写已获得的结果，结果待回时不要写成触发条件。':
        isAssessmentResult(branch,mid)?'请将评估结果填写完整。':'请将每条条件的来源与结果值填写完整。';
      const errEl=document.querySelector('[data-gap-editor] [data-branch-error]');
      if(errEl)errEl.textContent=activeGapBranch.error;else toast(activeGapBranch.error);
      return;
    }
    if(!canCommitTemplates(branch)){toast('模板与当前癌种不符，请移除后重新选择');return;}
    commitBranchTemplates(branch,id=>branch.plan_ids.push(id));
    branch.condition=gapBranchConditionText(branch,mid);
    if(isNew){
      if(!link){
        link={missing_id:mid,branches:[],seq:0};
        (stage.missingLinks??=[]).push(link);
      }
      link.seq=Number(oid.slice(1));
      link.branches.push(branch);
    }else{
      link.branches[index]=branch;
      notifyDetachedRelations(removeDetachedRelations(pid));
    }
  }
  activeGapBranch=null;
  render();document.getElementById('decision-'+pid+'-'+sid+'-'+mid)?.focus();
}
function removeGapBranch(pid,sid,mid,oid){
  const stage=gapStage(pid,sid),link=stageGapLink(pid,sid,mid);
  if(!link)return;
  if(link.branches.find(b=>b.outcome_id===oid)?.planUses&&!confirm('移除此分支及其中的本例补充？其他分支和方案卡会保留。'))return;
  link.branches=link.branches.filter(b=>b.outcome_id!==oid);
  if(!link.branches.length&&!link.assessment)stage.missingLinks=stage.missingLinks.filter(l=>l.missing_id!==mid);
  if(gapBranchDraft(pid,sid,mid,oid))activeGapBranch=null;
  const detached=removeDetachedRelations(pid);
  render();notifyDetachedRelations(detached,'已移除分支');
}
function unlinkStageGap(pid,sid,mid){
  const stage=gapStage(pid,sid);if(!stage)return;
  if(stageGapLink(pid,sid,mid)?.branches.some(b=>b.planUses)&&!confirm('移除该事项下的分支及本例补充？方案卡会保留。'))return;
  stage.missingLinks=stage.missingLinks.filter(l=>l.missing_id!==mid);activeGapBranch=null;
  notifyDetachedRelations(removeDetachedRelations(pid));
  render();
}
function branchPlanAction(pid,sid,mid,oid,action,planId){
  const branch=gapBranchDraft(pid,sid,mid,oid);
  if(!branch)return;
  if(action==='new'){
    addBlankPlan(id=>branch.plan_ids.push(id));
    toast('已新建方案卡，请回到阶段保存分支');return;
  }
  if(action==='remove'){
    if(branch.planUses?.[planId]&&!confirm('解除后会移除此分支内的本例补充，方案卡会保留。确定解除？'))return;
    branch.plan_ids=branch.plan_ids.filter(id=>id!==planId);
    removeUseData(branch,planId);
  }
  if(action==='link'&&state.plans.some(p=>p.id===planId)&&!branch.plan_ids.includes(planId))branch.plan_ids.push(planId);
  render();
}
function branchPlansHTML(pid,sid,mid,b,editable=true){
  const args=`'${pid}','${sid}','${mid}','${b.outcome_id}'`;
  const available=editable?state.plans.filter(p=>!b.plan_ids.includes(p.id)):[];
  const path=state.paths.find(p=>p.id===pid),stage=gapStage(pid,sid);
  const chips=b.plan_ids.map(id=>`<span class="pz-ref">${planUseButton(path,stage,gapPlanKey(mid,b.outcome_id),id)}${editable?`<button type="button" class="pz-unlink" aria-label="解除方案 ${id}" onclick="branchPlanAction(${args},'remove','${id}')">×</button>`:''}</span>`).join('');
  if(!editable)return `<span class="gap-branch-actions">${chips||'<span class="hint">待关联方案</span>'}</span>`;
  return `<div class="gap-branch-actions">${chips}${queuedTemplateHTML(pid,sid,gapPlanKey(mid,b.outcome_id),b)}
    <div class="branch-plan-tools">
      ${available.length?`<select class="sel" aria-label="引用已有方案" onchange="if(this.value)branchPlanAction(${args},'link',this.value)"><option value="">引用已有方案</option>${available.map(p=>planSelectOption(p)).join('')}</select>`:''}
      <button type="button" class="mini-btn" onclick="branchPlanAction(${args},'new')">＋ 新建方案</button>
    </div></div>`;
}
function gapBranchEditor(p){
  if(activeGapBranch?.pid!==p.id)return '';
  const {pid,sid,mid,branch:b,isNew,error}=activeGapBranch,stage=gapStage(pid,sid);
  const g=state.missingInformation.find(x=>x.id===mid);
  if(!g||!b)return '';
  const groups=ensureGapBranchGroups(b,mid);
  const result=isAssessmentResult(b,mid)?
    `<label class="branch-field gap-cond-fieldset"><span>评估结果</span>
      ${assessmentResultField(groups[0][0].value,'data-gap-cond-value',`gapCondSet('${pid}','${sid}','${mid}','${b.outcome_id}',0,0,'value',this.value)`)}
    </label>`:`
    <div class="branch-field gap-cond-fieldset" role="group" aria-labelledby="gap-condition-label">
      <span id="gap-condition-label">分支条件</span><div>${gapConditionUI(pid,sid,mid,b)}</div>
    </div>
    <div class="branch-field gap-cond-preview"><span>条件预览</span><span data-gap-cond-preview aria-live="polite">${esc(gapBranchConditionText(b,mid)||'条件尚未填写完整')}</span></div>`;
  return `<section class="gap-decision" data-gap-editor data-plan-branch="${gapPlanKey(mid,b.outcome_id)}" aria-label="编辑条件分支">
    <div class="branch-edit-title"><span>${esc(mid)}</span><b>${esc(stage.name)} · ${esc(g.item)}</b></div>
    ${result}
    <div class="branch-field gap-branch-plans-block"><span>关联方案</span>${branchPlansHTML(pid,sid,mid,b,true)}</div>
    ${inlinePlanHost(sid,gapPlanKey(mid,b.outcome_id))}
    <div class="branch-error" role="alert" data-branch-error>${esc(error)}</div>
    <div class="branch-editor-actions">
      ${isNew?'':`<button type="button" class="mini-btn danger" onclick="closeGapBranch(true)">移除本分支</button>`}
      <button type="button" class="mini-btn" onclick="closeGapBranch(false,true)">取消</button>
      <button type="button" class="mini-btn primary" onclick="closeGapBranch()">保存分支</button>
    </div></section>`;
}
function stageMissingHTML(p,s,showStage=false){
  return stageDecisions(s).map(d=>{
    const g=state.missingInformation.find(g=>g.id===d.missing_id);if(!g)return '';
    const args=`'${p.id}','${s.id}','${g.id}'`;
    const multi=d.branches.length>1||s.decisionMode==='条件分支';
    const addBranch=s.decisionMode==='方向未定'||s.decisionMode==='方案明确'?'':`<button type="button" class="mini-btn" onclick="openGapBranch(${args})">＋ 分支</button>`;
    return `<section class="gap-decision" tabindex="-1" id="decision-${p.id}-${s.id}-${g.id}">
      <div class="gap-decision-hd">
        <button type="button" class="gap-link-title" title="跳转到第 2 步查看待补充事项" onclick="jumpTo(2,'${g.id}')">${d.branches.length?'':'待评估 · '}<span>${esc(g.id)}</span> · ${showStage?esc(s.name)+' · ':''}${esc(g.item||'待填写事项')} ↗</button>
        <span class="gap-hd-actions">${addBranch}<button type="button" class="mini-btn danger" aria-label="移除待补充事项引用 ${g.id}" title="移除引用" onclick="unlinkStageGap(${args})">×</button></span>
      </div>
      ${d.branches.map(b=>`<div class="gap-result-compact ${multi?'gap-result':'stage-direct-result'}" data-plan-branch="${gapPlanKey(g.id,b.outcome_id)}" data-outcome="${b.outcome_id}">
        <span class="gap-cond-text"><strong class="${multi?'stage-condition-note':''}">${multi?(b.condition.trim()?'若 '+esc(b.condition):'分支条件待填写'):'适用条件 · '+esc(b.condition.trim()||'待填写')}</strong><span class="gap-arrow" aria-hidden="true">→</span>${branchPlansHTML(p.id,s.id,g.id,b,false)}</span>
        <span class="gap-row-btns"><button type="button" class="mini-btn" onclick="openGapBranch(${args},'${b.outcome_id}')">编辑</button><button type="button" class="mini-btn danger" aria-label="移除分支" title="移除分支" onclick="removeGapBranch(${args},'${b.outcome_id}')">×</button></span>
        ${stagePlanRelationsHTML(p,s,gapPlanKey(g.id,b.outcome_id))}
        ${inlinePlanHost(s.id,gapPlanKey(g.id,b.outcome_id))}
      </div>`).join('')}</section>`;
  }).join('');
}
function stagePlanName(id,plan){
  if(!plan)return id+'（引用已失效）';
  return plan.text?.trim()||id+'（未命名方案）';
}
// 阶段直接引用和分支目标独立保存。同一方案已经列在本阶段的分支里时，只折起重复的引用控件。
function syncStagePlanRefs(row){
  const field=row.querySelector('.stage-ref-field');if(!field)return;
  const list=field.querySelector('.pz-refs');
  const branchIds=new Set(Array.from(row.querySelectorAll('.pz-network [data-branch-plan],.net-branch-view [data-pid],.gap-branch-actions .pz-ref-open [data-stage-plan-name]'),
    el=>el.dataset.branchPlan||el.dataset.pid||el.dataset.stagePlanName));
  const refs=Array.from(list.querySelectorAll('[data-direct-plan]'));
  const stage=gapStage(row.closest('[data-route-path]')?.dataset.routePath,row.dataset.stageId);
  const overlap=refs.filter(el=>branchIds.has(el.dataset.directPlan)&&!stage?.planUses?.[el.dataset.directPlan]);
  const detailPlans=new Set([...branchIds,...refs.map(el=>el.dataset.directPlan)]);
  const headerNames=row.querySelectorAll('.pz-stage-heading .pz-stage-plans [data-stage-plan-name]');
  row.classList.toggle('stage-plans-in-details',branchIds.size>0&&Array.from(headerNames).every(el=>detailPlans.has(el.dataset.stagePlanName)));
  for(const ref of refs)ref.hidden=overlap.includes(ref);
  field.hidden=overlap.length>0&&overlap.length===refs.length&&!list.querySelector('[data-create-stage-plan]');
}
function setPathPlanName(plan,value){
  plan.text=value;
  const name=stagePlanName(plan.id,plan);
  for(const label of document.querySelectorAll('[data-stage-plan-name]')){
    if(label.dataset.stagePlanName===plan.id)label.textContent=name;
  }
  for(const option of document.querySelectorAll('[data-plan-option]')){
    if(option.dataset.planOption===plan.id)option.textContent=plan.id+' · '+name;
  }
}
// 缩略行、关系编辑和清理共用同一套方案归属，覆盖直接引用、缺失信息分支和路径节点。
function stagePlanIds(p,nodes=new Map((p.network?.nodes||[]).map(n=>[n.id,n]))){
  const planIds=new Map(p.stages.map(s=>[s.id,new Set(s.plans)]));
  for(const source of nodes.values()){
    if(!planIds.has(source.stage))continue;
    const ids=planIds.get(source.stage);
    if(source.plan)ids.add(source.plan);
    for(const edge of source.edges)for(const id of edge.extraPlans||[])ids.add(id);
    for(const edge of netEdgeRows(source)){
      const target=nodes.get(edge.to);
      if(edge.bad||!target||!planIds.has(target.stage)||target.stage===source.stage)continue;
      if(edge.kind==='条件分支'&&target.plan)ids.add(target.plan);
    }
  }
  for(const s of p.stages){
    const ids=planIds.get(s.id);
    for(const link of s.missingLinks||[])for(const branch of link.branches)for(const id of branch.plan_ids)ids.add(id);
  }
  return planIds;
}
function stageRouteHeadings(p){
  const nodes=new Map((p.network?.nodes||[]).map(n=>[n.id,n]));
  const planIds=stagePlanIds(p,nodes),links=stageConnections(p);
  const plans=new Map(state.plans.map(plan=>[plan.id,plan]));
  const layout=stageListStructure(p,links);
  const headings=new Map();
  layout.order.forEach(s=>{
    const entries=links.filter(l=>l.to===s.id&&l.type!=='返回复评');
    const outgoing=links.filter(l=>l.from===s.id&&l.type!=='返回复评');
    // 颜色取自实际连接；混合入口分别在连接说明中着色。
    let flow='';
    if(entries.length&&entries.every(l=>stageHasAlternative(l,links))){
      flow='choice';
    }else{
      const sequence=entries.length?entries:outgoing;
      if(sequence.length&&sequence.every(l=>!l.parallel&&(l.type==='序贯'||(l.type==='条件分支'&&!stageHasAlternative(l,links))))){
        flow='sequence';
      }
    }
    const decisions=[...new Set([...nodes.values()].filter(n=>n.stage===s.id&&n.type==='决策点').map(n=>{
      const edges=netEdgeRows(n);
      return edges.length===1&&stagePlanOutcomes(n,edges)?'适用条件 · '+esc(stageResultText(edges[0])):esc(n.name);
    }).filter(Boolean))];
    for(const link of s.missingLinks||[]){
      if(!link.branches.length)decisions.push('待评估 '+esc(link.missing_id));
      else if(link.branches.length===1&&s.decisionMode!=='条件分支')decisions.push('适用条件 · '+esc(link.branches[0].condition.trim()||'待填写'));
    }
    const judgmentNote=s.basedOn?.length?'依据 '+esc(s.basedOn.join('、')):'';
    const note=[judgmentNote,...decisions,stageLinkNotes(p,s,links)].filter(Boolean).join(' · ');
    const ids=planIds.get(s.id);
    const names=Array.from(ids,id=>`<span class="stage-plan-ref">${esc(id)} <span data-stage-plan-name="${esc(id)}">${esc(stagePlanName(id,plans.get(id)))}</span></span>`).join('、');
    const summary=ids.size?`<span class="pz-stage-plans"><span class="pz-stage-plan-count">${ids.size} 个方案</span><span class="pz-stage-plan-names">${names}</span></span>`:'';
    headings.set(s.id,`<span class="pz-stage-caption"${flow?' data-stage-flow="'+flow+'"':''}><span class="pz-stage-title">${esc(s.name||'未命名阶段')}</span>${note?`<span class="pz-stage-note">${note}</span>`:''}${summary}</span>`);
  });
  const branches=new Map(p.stages.map(s=>[s.id,stagePlanBranches(p,s)]));
  return {headings,planIds,branches,links,rows:stageBranchRows(layout,links),count:links.length};
}
// 通过原路径号和任务号反查每处方案，跨阶段调整时不改动方案编号。
function planLocationsById(routes){
  const locations=new Map();
  const items=new Map(state.missingInformation.map(g=>[g.id,g.item.trim()]));
  for(const path of state.paths){
    const route=routes.get(path.id);
    const byStage=new Map();
    for(const {stage} of route.rows){
      const here=new Map();
      byStage.set(stage.id,here);
      for(const id of route.planIds.get(stage.id)){
        const placement={path,stage,conditions:[]};
        here.set(id,placement);
        if(!locations.has(id))locations.set(id,[]);
        locations.get(id).push(placement);
      }
    }
    // 所属分支由引用位置推导，编辑或取消分支都不向共享方案写入条件。
    function add(stageId,ids,source,result){
      if(!result)return;
      for(const id of ids){
        const rows=byStage.get(stageId)?.get(id)?.conditions;
        if(rows&&!rows.some(r=>r.source===source&&r.result===result))rows.push({source,result});
      }
    }
    for(const link of route.links){
      if(!link.node&&link.type==='条件分支'&&link.criterion){
        add(link.to,route.planIds.get(link.to)||[],'进入阶段',link.criterion);
      }
    }
    for(const stage of path.stages){
      for(const {missing_id:mid,branches} of stage.missingLinks||[]){
        const source=[mid,items.get(mid)].filter(Boolean).join(' · ');
        for(const branch of branches){
          const result=branch.groups?.length&&gapBranchRulesValid(branch)
            ?gapBranchConditionText(branch,mid):branch.condition?.trim();
          add(stage.id,branch.plan_ids,source,result);
        }
      }
    }
    // 同一评估结果可以同时指向主方案及附加方案。
    const nodes=new Map((path.network?.nodes||[]).map(n=>[n.id,n]));
    for(const node of nodes.values()){
      for(const edge of netEdgeRows(node)){
        if(edge.kind!=='条件分支'||edge.bad)continue;
        const target=nodes.get(edge.to);
        add(node.stage,[target?.plan,...(node.edges[edge.edgeIndex].extraPlans||[])],node.name||'评估结果',stageResultText(edge));
      }
    }
  }
  return locations;
}
// 每个阶段只维护一项决策，分支和方案仍按路径号和阶段号定位。
function phaseLead(phase){
  return `<input type="number" min="1" step="1" inputmode="numeric"
    class="phase-number" data-stage-order="${phase.id}" aria-label="阶段序号" aria-describedby="stage-order-help"
    title="填写正整数，同号并行，异号从小到大执行" value="${phase.order}">`;
}
function treatmentEditorHTML(routes){
  const phases=treatmentStages();
  const views=new Map();
  for(const p of state.paths){
    const route=routes.get(p.id);
    const hasNetwork=Boolean(p.network?.nodes.length);
    views.set(p.id,{p,route,hasNetwork,ordered:hasNetwork?netPathOrder():[],
      editingGap:activeGapBranch?.pid===p.id&&gapBranchEditor(p),
      editingEdge:hasNetwork&&focusedBranchIndex!==null&&netEdge(editingBranchNode,focusedBranchIndex)});
  }
  function drawStage(phase){
    const {pid,sid}=phase.tasks[0];
    const {p,route,hasNetwork,ordered,editingGap,editingEdge}=views.get(pid);
    const st=gapStage(pid,sid),rowId=stageRowId(pid,sid);
    const refs=st.plans.map(id=>`<span class="pz-ref" data-direct-plan="${esc(id)}">
      ${planUseButton(p,st,'',id)}<button type="button" class="pz-unlink" aria-label="解除方案 ${esc(id)}" onclick="pathStageDelRef('${pid}','${sid}','${id}')">×</button></span>`).join('');
    const pending=st.decisionMode==='方向未定',direct=st.decisionMode==='方案明确';
    const sel=pending||st.decisionMode==='条件分支'?'':stageRefPicker(p,st,route);
    const nodes=(p.network?.nodes||[]).filter(n=>n.stage===sid);
    const pinned=pinnedStageRows.has(rowId);
    const sizes=[...nodes.map(n=>netEdgeRows(n).filter(e=>e.kind==='条件分支').length),...(st.missingLinks||[]).map(l=>l.branches.length)];
    const count=sizes.reduce((sum,n)=>sum+(n>1||st.decisionMode==='条件分支'?n:0),0);
    const meta=[esc(!count&&sizes.includes(1)&&st.status==='后续（按条件）'?'后续':st.status),
      st.decisionMode==='条件分支'&&count?'':esc(st.decisionMode),
      count?`<span class="stage-condition-note">${count} 条条件分支</span>`:''].filter(Boolean).join(' · ');
    const editingHere=editingGap&&activeGapBranch.sid===sid;
    const network=hasNetwork&&!editingHere?`<div data-net-preview="${sid}">${netPreview(sid,ordered,route)}</div>`:'';
    const decisions=editingHere?editingGap:editingEdge&&netNode(editingBranchNode)?.stage===sid?'':stageMissingHTML(p,st);
    const advanced=stageRelationDrafts.has(st),scenario=stageScenario(p,st);
    const stagePrefs=`<details class="stage-advanced" ${advanced?'open':''}>
      <summary>高级设置</summary>
      <div class="stage-pref-bar"><label>阶段治疗场景
        <select class="sel" onchange="setStageScenario('${pid}','${sid}',this.value)">
        <option value="">沿用默认场景${!st.scenario&&scenario?' · '+esc(scenario):''}</option>
        ${cfg().scenarios.map(v=>`<option ${v===st.scenario?'selected':''}>${esc(v)}</option>`).join('')}</select></label>
        ${p.stages.length>1&&!advanced?`<button type="button" class="mini-btn" onclick="openStageRelations('${pid}','${sid}')">设置阶段连接</button>`:''}
      </div>
      ${advanced?stageRelationEditor(p,st,route.links):''}
    </details>`;
    const branchPicker=advanced?'':stageBranchPickerHTML(p,st);
    const stageActions=direct?'':`<span class="stage-action-bar">
      <button type="button" class="mini-btn" aria-expanded="${activeStageBranchPicker?.pid===pid&&activeStageBranchPicker?.sid===sid}" onclick="openStageBranchPicker('${pid}','${sid}')">＋ ${pending?'待评估项':'条件分支'}</button>
    </span>`;
    return `<section data-phase-id="${phase.id}" class="treatment-phase">
      <section class="pz-stage" data-route-path="${pid}" data-stage-id="${sid}" data-review-row id="${rowId}" data-view="${pinned?'pinned':'closed'}"
      onpointermove="hoverPathStage(this,event)" onpointerleave="exitStageHover(this)" onclick="clickPathStage(this,event)">
      <div class="pz-stage-head">
        ${phaseLead(phase)}
        <button type="button" class="pz-stage-toggle" aria-controls="${rowId}-details"
          aria-expanded="${pinned}" aria-pressed="${pinned}" title="${pinned?'取消固定并收起':'固定展开阶段'}">
          <span class="pz-stage-heading"><span data-stage-heading="${sid}">${route.headings.get(sid)}</span></span>
          <span class="pz-stage-meta">${meta}</span>
        </button>
        <button type="button" class="mini-btn danger stage-remove" data-delete-phase aria-label="删除阶段 ${esc(treatmentStageTitle(phase))}" title="删除阶段" onclick="removeTreatmentStage('${phase.id}')">×</button>
      </div>
      <div data-plan-picker-host></div>
      <div class="pz-stage-reveal" id="${rowId}-details" ${pinned?'':'inert'} onfocusin="if(event.target.matches('input,select,textarea'))setStageView(this.closest('.pz-stage'),'pinned')"><div class="pz-stage-clip"><div class="pz-stage-body">
        <div class="stage-top-bar"><label class="pz-stage-field stage-name-field"><span>阶段</span><input class="pz-sn-inp pz-stage-name" aria-label="阶段名称" value="${esc(st.name)}" oninput="pathStageSetName('${pid}','${sid}',this.value)" placeholder="填写阶段名称"></label>${stageActions}</div>
        ${stageJudgmentField(p,st)}
        ${stageDecisionField(p,st)}
        ${branchPicker}
        ${advanced?'':stageRelationEditor(p,st,route.links)}
        ${!refs&&!sel?'':`<div class="pz-stage-field stage-ref-field"><span class="stage-ref-label">引用方案</span><div class="pz-refs">${refs}${sel}</div></div>`}
        ${stagePlanRelationsHTML(p,st)}
        ${inlinePlanHost(st.id)}
        <div class="net-preview pz-network">${network}${decisions}</div>
        ${(route.branches.get(st.id)||[]).filter(b=>b.nodeId).map(b=>
          (b.draft?'':stagePlanRelationsHTML(p,st,b.key))+inlinePlanHost(st.id,b.key)).join('')}
        ${stagePrefs}
      </div></div></div></section>
    </section>`;
  }
  const items=phases.map(drawStage).join('');
  const templates=PATH_TPL[state.cancer];
  const start=!phases.length&&templates?.length?`<label class="scene-settings stage-template">从模板添加阶段
    <select aria-label="从模板添加阶段" class="sel" onchange="startTreatmentTemplate(this.value)">
      <option value="" disabled selected>选择阶段模板</option>
      ${templates.map((t,i)=>`<option value="${i}">${esc(t.name)}</option>`).join('')}
    </select></label>`:'';
  return `${start}
    <div class="stage-order-bar"><span id="stage-order-help">${phases.length?'按序号自动排序。同号并行，序号小的先执行。':''}</span><button type="button" class="mini-btn" data-undo-stage ${canUndoTreatmentOrder()?'':'hidden'}>撤销改号</button></div>
    <div class="pz-lane" data-review-list onpointerleave="leaveStageLane(this,event)">${items}<button type="button" class="mini-btn pz-stage-add" onpointermove="hoverPathStage(this,event)" onpointerleave="exitStageHover(this)" onclick="addTreatmentStage()">＋ 添加治疗阶段</button></div>`;
}
