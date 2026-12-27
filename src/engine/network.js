// 路径分支直接记录条件和目标，方案关系由任务或结果中的分组管理。
function relationPlanName(p){
 const text=p.text||'未命名方案';
 if(text.startsWith('dMMR/MSI-H 分支：')&&text.includes('观察+严密随访'))return 'dMMR/MSI-H：观察随访或临床试验分支';
 return text;
}
function triggerOptions(options,current){
 const values=options.includes(current)||!current?options:[current,...options];
 return values.map(v=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(v)}</option>`).join('');
}
function relRefs(){
 const raw=facts.filter(canLinkJudgmentFact).map(f=>({id:f.id,text:f.text,label:f.text}));
 return raw.concat(state.judgments.filter(hasJudgmentText).map(j=>({id:j.id,text:clinicalText(j),label:clinicalText(j)})));
}
function isWaitingForResult(value){
 const compact=String(value??'').replace(/[\s，。,.；;！!]/g,'');
 return /^(?:(?:检查|检验|检测)?结果)?(?:未回(?:报)?|未出|未返回|尚未回(?:报)?|尚未出|还没出|待回(?:报)?|待出|待出结果|待结果(?:回报)?|等待结果(?:回报)?|等待回报|未有结果|尚无结果)$/.test(compact);
}
/* 路径预览和缺失信息编辑共用的选项与引用。 */
function pathOptions(values,current,empty){
 return (empty?`<option value="">${esc(empty)}</option>`:'')+values.map(v=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(v)}</option>`).join('');
}
function pathRef(id){
 const found=relRefs().find(ref=>ref.id===id);
 return found?`<button type="button" class="mini-btn path-link" title="${esc(found.text)}" data-ref="${esc(id)}" onclick="jumpTo(this.dataset.ref.startsWith('F')?1:2,this.dataset.ref)">${esc(id)}</button>`:(id?`<span class="hint">${esc(id)}（来源不可用）</span>`:'');
}
function pathPlanLinks(s){
 return s.plans.map(id=>{
  const p=state.plans.find(x=>x.id===id);
  return p?`<button type="button" class="mini-btn path-link" data-pid="${esc(id)}" onclick="jumpTo(3,this.dataset.pid)">${esc(id)} · <span data-stage-plan-name="${esc(id)}">${esc(stagePlanName(id,p))}</span></button>`:`<span class="path-empty">${esc(id)}（方案不存在，请解除关联）</span>`;
 }).join('')||'<div class="path-empty">暂无关联方案。既往阶段可只关联病历依据。</div>';
}

// 网络只连接节点。跨阶段连接由阶段关系编辑器维护。
const NET_AXES=['评估结论','可切除性','复评结果','治疗耐受性','生物标志物','其他指标'];
const netSourceModes=new WeakMap();
const NET_OPS=['等于','不等于','大于','大于或等于','小于','小于或等于'];
const net=()=>state.pathway.network;
// 编辑中的临时目标不写入网络，保存分支时一次性提交。
let nodeBranchDraft=null;
function netNode(id){
  if(nodeBranchDraft&&editingBranchNode){
    if(nodeBranchDraft.node.id===id)return nodeBranchDraft.node;
    const pending=nodeBranchDraft.targets.find(n=>n.id===id);
    if(pending)return pending;
  }
  return net().nodes.find(n=>n.id===id);
}
const netStage=id=>state.pathway.stages.find(s=>s.id===id);
const netRule=()=>({field:'',op:'等于',value:'',neg:false});
const netEdge=(id,i)=>netNode(id)?.edges[i];
const PLAN_PATH_MODALITY={'靶向治疗':'靶向','免疫治疗':'免疫','内分泌治疗':'内分泌治疗','主动监测':'观察随访','术后随访':'术后随访','外照射':'外照射放疗','近距离放疗':'近距离放疗','放射治疗':'放疗'};
function netPlanModality(p){
 if(!p?.plan_type)return '治疗方式待标注';
 const stored=[...new Set((p.subtypes||[]).filter(v=>(PLAN_TYPES[p.plan_type]||[]).includes(v)&&v!=='其他'))];
 const label=v=>PLAN_PATH_MODALITY[v]||v;
 if(!stored.length)return label(p.plan_type);
 const names=stored.map(label);
 if(names.length===1)return names[0];
 return p.subtype_link==='联合'?names.join('＋'):names.join('／')+'（关系待确认）';
}
function netLabel(n){
 if(!n)return '未选节点';
 if(n.type==='具体方案'){
  const plan=state.plans.find(p=>p.id===n.plan),modality=netPlanModality(plan);
  const name=plan?.text?.trim();
  return name&&name!==modality?name+'（'+modality+'）':modality;
 }
 if(n.name.trim())return n.name.trim();
 return state.plans.find(p=>p.id===n.plan)?.text||'未命名节点';
}
let editingBranchNode='',focusedBranchIndex=null,branchEditError='';
let activeStageBranchPicker=null;
function cleanupUnusedBranchTarget(target){
 if(!target||!branchCreatedTargets.has(target)||target.type!=='具体方案'||target.edges.length||target.ref||target.name||net().entry===target.id)return;
 const used=net().nodes.some(n=>n.edges.some(e=>e.to===target.id));
 if(!used){
  const idx=net().nodes.indexOf(target);
  if(idx>=0)net().nodes.splice(idx,1);
 }
}
function clearBranchEditState(){
 editingBranchNode='';focusedBranchIndex=null;nodeBranchDraft=null;branchEditError='';
}
function editNodeBranches(id,add=false,edgeIndex=null){
 const source=net().nodes.find(n=>n.id===id);if(!source)return;
 if(editingBranchNode!==id&&!canStartDecisionEdit())return;
 if(!add&&edgeIndex===null&&editingBranchNode===id){
  saveNodeBranches(id);return;
 }
 pinPathStage(state.pathway.id,source.stage);
 netSnapshotOpen();
 activeGapBranch=null;activeStageBranchPicker=null;branchEditError='';
 if(editingBranchNode!==id){
  nodeBranchDraft={node:structuredClone(source),targets:[],seq:net().seq,initial:JSON.stringify(source.edges)};
 }
 const n=nodeBranchDraft.node;
 nodeBranchDraft.adding=add;
 if(add){
  const existingField=n.edges.find(e=>e.type==='条件分支'&&e.groups?.[0]?.[0]?.field)?.groups[0][0].field||'field:评估结论';
  n.edges.push({type:'条件分支',to:'',timing:'',basis:'',stageCriterion:'',groups:[[{field:existingField,op:'等于',value:'',neg:false}]]});
  editingBranchNode=id;focusedBranchIndex=n.edges.length-1;
 }else if(edgeIndex!==null&&n.edges[edgeIndex]){
  editingBranchNode=id;focusedBranchIndex=edgeIndex;
 }else{
  const condIndexes=n.edges.map((e,idx)=>e.type==='条件分支'?idx:-1).filter(idx=>idx>=0);
  editingBranchNode=id;focusedBranchIndex=condIndexes.length===1?condIndexes[0]:null;
 }
 render();
 const editor=document.querySelector(`[data-branch-editor="${id}"]`);
 (editor?.querySelector('[data-branch-cond-input]')||editor?.querySelector('input,select'))?.focus();
}
function saveNodeBranches(id){
 if(!nodeBranchDraft||editingBranchNode!==id)return;
 const n=nodeBranchDraft.node,source=net().nodes.find(x=>x.id===id);
 if(!source){clearBranchEditState();render();return;}
 if(JSON.stringify(source.edges)!==nodeBranchDraft.initial){toast('阶段连接已修改，请取消后重新编辑分支');return;}
 const indexes=n.edges.flatMap((e,i)=>e.type==='条件分支'&&
   (focusedBranchIndex===null||focusedBranchIndex===i||queuedTemplates(e).length||JSON.stringify(source.edges[i])!==JSON.stringify(e))?[i]:[]);
 for(const idx of indexes){
  const e=n.edges[idx];
  if(!e||e.type!=='条件分支')continue;
  const target=netNode(e.to);
  if(!canCommitTemplates(e)){toast('模板与当前癌种不符，请移除后重新选择');return;}
  const selected=Boolean(target&&netStage(target.stage)&&target.id!==n.id);
  const err=validateBranchEdge(e,selected||queuedTemplates(e).length>0,isWaitingForResult,f=>Boolean(netSourceLabel(f)));
  if(err){
   branchEditError=(indexes.length>1?`分支 ${idx+1}：`:'')+err;
   const box=document.querySelector(`[data-branch-editor="${id}"]`)?.parentElement?.querySelector('[data-branch-error]');
   if(box)box.textContent=branchEditError;else toast(branchEditError);
   return;
  }
 }
 // 先校验所有编辑中的条件，再一次性建立模板卡与节点，取消时不改原网络。
 for(const idx of indexes)commitBranchTemplates(n.edges[idx],pid=>attachNodePlan(id,idx,pid));
 const previous=source.edges.map(e=>e.to);
 const targets=nodeBranchDraft.targets.filter(t=>n.edges.some(e=>e.to===t.id));
 source.edges=n.edges;
 if(targets.length){
  net().nodes.push(...targets);
  net().seq=nodeBranchDraft.seq;
 }
 clearBranchEditState();
 for(const tid of previous)cleanupUnusedBranchTarget(netNode(tid));
 tidyStageGroups(state.pathway);
 const detached=removeDetachedRelations(state.pathway.id);
 render();notifyDetachedRelations(detached,'分支条件已保存');
}
function cancelNodeBranches(id){
 if(editingBranchNode!==id)return;
 clearBranchEditState();
 render();
}
function removeNodeBranch(id,index){
 if(editingBranchNode===id){
  // 新建时的行号只属于草稿，不能用它删除原网络中同一位置的分支。
  if(nodeBranchDraft.adding){cancelNodeBranches(id);return;}
  if(focusedBranchIndex===null){
   nodeBranchDraft.node.edges.splice(index,1);
   branchEditError='';render();return;
  }
  clearBranchEditState();
 }
 const n=netNode(id);if(!n||!n.edges[index]){render();return;}
 const removed=n.edges[index],target=netNode(removed.to);
 n.edges.splice(index,1);
 cleanupUnusedBranchTarget(target);
 branchEditError='';
 tidyStageGroups(state.pathway);
 const detached=removeDetachedRelations(state.pathway.id);
 render();notifyDetachedRelations(detached,'已移除分支');
}
function netGroupEdit(id,i,g,k){
 const a=netEdge(id,i)?.groups;if(!a)return;
 if(g===-1)a.push([netRule()]);
 else if(k===-1)a[g].push(netRule());
 else if(k===-2&&a.length>1)a.splice(g,1);
 else if(k>=0&&a[g].length>1)a[g].splice(k,1);
 render();
}
function netSetRule(id,i,g,k,key,v){
 const rule=netEdge(id,i)?.groups[g]?.[k];
 if(!rule||(key==='field'&&v&&!v.startsWith('field:')&&!branchSourceOptions().some(([id])=>id===v)))return;
 if(!['field','op','value'].includes(key))return;
 if(key==='op')rule.neg=false;
 rule[key]=v;netRefresh();
}
function netOptions(rows,selected,empty){
 const valid=rows.some(([v])=>v===selected);
 return '<option value="">'+esc(empty)+'</option>'+
  (selected&&!valid?`<option value="${esc(selected)}" selected>${esc(selected)}（已不可用）</option>`:'')+
  rows.map(([v,t])=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(t)}</option>`).join('');
}
// 手填指标用 field: 前缀，事实、结论及待补充事项用各自的稳定编号。
function netSourceLabel(field,friendly=false){
 if(!field)return '';
 if(field.startsWith('field:'))return field.slice(6).trim();
 const gap=branchSourceOptions().find(([id])=>id===field);
 if(gap)return gap[1];
 const ref=relRefs().find(x=>x.id===field);
 return ref?(friendly?ref.label:ref.id+' · '+ref.label):'';
}
function netSourceControls(id,i,g,k,rule,gaps){
 const args=`'${id}',${i},${g},${k}`,field=rule.field||'';
 const custom=field.startsWith('field:')&&!NET_AXES.includes(field.slice(6));
 if(netSourceModes.get(rule)??custom){
   return `<input class="inp" aria-label="手动输入条件来源" placeholder="输入条件来源" value="${esc(netSourceLabel(field))}" oninput="netSetRule(${args},'field',this.value.trim()?'field:'+this.value.trim():'')"><button type="button" class="mini-btn" aria-label="返回条件来源下拉框" onclick="switchNetSourceMode(${args},this,false)">从列表选</button>`;
 }
 const axes=NET_AXES.map(label=>['field:'+label,label]);
 const options=rows=>rows.map(([value,label])=>`<option value="${esc(value)}" ${value===field?'selected':''}>${esc(label)}</option>`).join('');
 const known=axes.concat(gaps).some(([value])=>value===field);
 const prompt=field?(netSourceLabel(field)||field+'（来源不可用）'):'选择来源或手动输入';
 return `<select class="sel" aria-label="条件来源" onchange="if(this.value==='__manual')switchNetSourceMode(${args},this,true);else netSetRule(${args},'field',this.value)">
   ${known?'':`<option hidden disabled selected value="${esc(field)}">${esc(prompt)}</option>`}
   ${gaps.length?`<optgroup label="已记录的缺失项">${options(gaps)}</optgroup>`:''}
   <optgroup label="通用指标">${options(axes)}</optgroup><option value="__manual">手动输入…</option></select>`;
}
function switchNetSourceMode(id,i,g,k,control,manual){
 const rule=netEdge(id,i).groups[g][k],box=control.closest('.net-source');
 netSourceModes.set(rule,manual);
 box.innerHTML=netSourceControls(id,i,g,k,rule,branchSourceOptions());
 const field=box.querySelector(manual?'input':'select');
 field.focus();
 if(manual)field.select();
}
function netRuleValid(r){
 return Boolean(r?.value?.trim()&&!isWaitingForResult(r.value)&&NET_OPS.includes(r.op)&&netSourceLabel(r.field));
}
function netGuard(e){
 if(e.stageCriterion)return e.stageCriterion;
 if(!e.groups?.length||e.groups.some(a=>!a.length||a.some(r=>!netRuleValid(r))))return '';
 return e.groups.map(a=>'('+a.map(r=>netSourceLabel(r.field)+' '+comparisonOperator(r)+' '+r.value.trim()).join(' 且 ')+')').join(' 或 ');
}
function netConditionUI(n,e,i){
 const gaps=branchSourceOptions();
 return `<div class="hint">组内条件需同时满足，组间满足任一组即可。只填写已获得的结果。</div>
 ${e.groups.map((g,a)=>`<div class="net-cond-group"><div class="path-bar"><b>${a?'或 · ':''}条件组 ${a+1}</b>${e.groups.length>1?`<button type="button" class="mini-btn danger" onclick="netGroupEdit('${n.id}',${i},${a},-2)">移除本组</button>`:''}</div>
  ${g.map((r,k)=>`<div class="net-rule" data-net-rule="${a}-${k}">
   <div class="net-source">${netSourceControls(n.id,i,a,k,r,gaps)}</div>
   <select aria-label="判断方式" class="sel" onchange="netSetRule('${n.id}',${i},${a},${k},'op',this.value)">${pathOptions(NET_OPS,comparisonOperator(r))}</select>
   <input aria-label="实际结果值" class="inp" value="${esc(r.value)}" placeholder="实际结果值" oninput="netSetRule('${n.id}',${i},${a},${k},'value',this.value)">
   ${g.length>1?`<button type="button" class="mini-btn danger" onclick="netGroupEdit('${n.id}',${i},${a},${k})">移除此条件</button>`:''}</div>`).join('')}
  <button type="button" class="mini-btn" onclick="netGroupEdit('${n.id}',${i},${a},-1)">＋ 条件（且）</button></div>`).join('')}
  <button type="button" class="mini-btn" onclick="netGroupEdit('${n.id}',${i},-1,0)">＋ 条件组（或）</button>`;
}
function netEdgeRows(n){
 return n.edges.flatMap((e,edgeIndex)=>{
  if(!e.type)return [{edgeIndex,to:'',kind:'待选关系',text:'未选择关系类型',bad:true}];
  const dest=netNode(e.to),guard=e.type==='条件分支'?netGuard(e):'';
  const bad=!dest||!netStage(dest.stage)||dest.id===n.id||(e.type==='条件分支'&&!guard);
  const parallel=!bad&&dest.stage!==n.stage&&e.type!=='返回复评'&&Boolean(e.parallel);
  return [{edgeIndex,to:bad?'':dest.id,kind:e.type,parallel,text:bad?'目标节点或条件未填完整':guard?'若 '+guard:e.type==='序贯'?'完成此步后':'返回复评',timing:e.timing,basis:e.basis,criterion:e.stageCriterion,friendly:guard?netFriendlyGuard(e):'',bad}];
 });
}
const branchCreatedTargets=new WeakSet();
function setNodePlan(node,edge,planId){
  const stage=netStage(netNode(edge.to)?.stage)||netStage(node.stage);
  // 只有终点方案可复用，避免把其他分支的后续连接带进来。
  let target=[...net().nodes,...nodeBranchDraft.targets].find(n=>n.id!==node.id&&n.stage===stage.id&&n.type==='具体方案'&&n.plan===planId&&!n.edges.length&&!n.ref);
  if(!target){
    target={id:'N'+String(++nodeBranchDraft.seq).padStart(2,'0'),stage:stage.id,type:'具体方案',plan:planId,ref:'',name:'',edges:[]};
    nodeBranchDraft.targets.push(target);branchCreatedTargets.add(target);
  }
  edge.to=target.id;
  if(edge.extraPlans)edge.extraPlans=edge.extraPlans.filter(id=>id!==planId);
}
function attachNodePlan(id,i,planId){
  const node=netNode(id),edge=node.edges[i];
  // 追加的方案属于这条边。多个分支可能指向同一终点，不能改写共用的终点方案。
  if(!netNode(edge.to)?.plan&&editingBranchNode===id)setNodePlan(node,edge,planId);
  else (edge.extraPlans??=[]).push(planId);
}
function removeNodeExtraPlan(id,i,planId){
  const edge=netEdge(id,i);
  if(editingBranchNode!==id||!edge?.extraPlans)return;
  if(edge.planUses?.[planId]&&!confirm('解除后会移除此处的本例补充，方案卡会保留。确定解除？'))return;
  removeUseData(edge,planId);
  edge.extraPlans=edge.extraPlans.filter(v=>v!==planId);render();
}
function chooseBranchPlan(nodeId,index,selection){
  if(!nodeBranchDraft||editingBranchNode!==nodeId)return;
  const node=netNode(nodeId),edge=netEdge(nodeId,index);
  if(!node||edge?.type!=='条件分支'||!selection)return;
  const current=netNode(edge.to),stage=netStage(current?.stage)||netStage(node.stage);
  if(!stage)return;
  if(current?.plan===selection)return;
  if(edge.planUses?.[current?.plan]&&!confirm('更换方案会移除此处原方案的本例补充。确定更换？')){render();return;}
  const attach=planId=>{
    if(current?.plan)removeUseData(edge,current.plan);
    setNodePlan(node,edge,planId);
  };
  if(selection==='__new'){
    addBlankPlan(attach);
    toast('已新建方案卡，请回到阶段保存分支');
  }else if(state.plans.some(p=>p.id===selection)&&current?.plan!==selection){
    attach(selection);branchEditError='';render();
  }
}
// 短结果保持一行，较长的评估说明可随编辑区宽度换行。
function assessmentResultField(value,attribute,handler){
  return `<textarea rows="1" class="inp branch-assessment" ${attribute} aria-label="评估结果" placeholder="填写对应这一分支的评估结果" oninput="${handler}">${esc(value)}</textarea>`;
}
function netBranchEditor(n,e,i,route){
  if(e.type!=='条件分支')throw new Error('仅允许在分支编辑器中编辑条件分支');
  const target=netNode(e.to),selected=target?.plan||'';
  const hasPlan=selected&&state.plans.some(p=>p.id===selected);
  const prior=e.to&&!hasPlan?(target?netLabel(target):e.to+'（已不可用）'):'';
  const clearErr=`if(branchEditError){branchEditError='';const errEl=this.closest('[data-net-preview-node]')?.querySelector('[data-branch-error]');if(errEl)errEl.textContent='';}`;
  let condition='',legend='触发条件';
  if(e.stageManaged||e.stageCriterion||!e.groups?.length){
    legend='评估结果';
    condition=assessmentResultField(e.stageCriterion||'','data-branch-cond-input',`netEdge('${n.id}',${i}).stageCriterion=this.value;${clearErr}netRefresh()`);
  }else if(isSimpleBranchCondition(e)&&e.groups[0][0].op==='等于'&&
    (e.groups[0][0].field==='field:评估结论'||namedMissingInfo().some(g=>g.id===e.groups[0][0].field))){
    const rule=e.groups[0][0];
    legend=rule.field==='field:评估结论'?'评估结果':esc(netSourceLabel(rule.field))+' · 评估结果';
    condition=assessmentResultField(rule.value,'data-branch-cond-input',`netSetRule('${n.id}',${i},0,0,'value',this.value);${clearErr}`);
  }else if(isSimpleBranchCondition(e)){
    const rule=e.groups[0][0],gaps=branchSourceOptions();
    condition=`<div class="branch-simple-row" data-net-rule="0-0">
      <div class="net-source">${netSourceControls(n.id,i,0,0,rule,gaps)}</div>
      <select aria-label="判断方式" class="sel branch-op" onchange="netSetRule('${n.id}',${i},0,0,'op',this.value);${clearErr}">${pathOptions(NET_OPS,rule.op)}</select>
      <input data-branch-cond-input aria-label="实际结果值" class="inp branch-val" value="${esc(rule.value)}" placeholder="填写进入此分支的结果值" oninput="netSetRule('${n.id}',${i},0,0,'value',this.value);${clearErr}">
    </div>
    <details class="branch-adv-cond"><summary>高级组合条件（且 / 或）</summary>${netConditionUI(n,e,i)}</details>`;
  }else{
    condition=netConditionUI(n,e,i);
  }
  const title=n.edges.filter(x=>x.type==='条件分支').length===1?'适用条件':'分支 '+(i+1);
  const key=nodePlanKey(n.id,i);
  const extra=(e.extraPlans||[]).map(id=>`<span class="pz-ref">${pathPlanLinks({plans:[id]})}<button type="button" class="pz-unlink" aria-label="解除方案 ${id}" onclick="removeNodeExtraPlan('${n.id}',${i},'${id}')">×</button></span>`).join('');
  return `<section class="net-branch-fields" data-net-edge="${i}" data-plan-branch="${key}" aria-label="${title}">
    <div class="path-bar"><b>${title}</b><button type="button" class="mini-btn danger" onclick="removeNodeBranch('${n.id}',${i})">移除此分支</button></div>
    <fieldset><legend>${legend}</legend>${condition}</fieldset>
    <label><b>进入方案</b><select class="sel" aria-label="进入方案" ${hasPlan?'data-branch-plan="'+esc(selected)+'"':''} onchange="chooseBranchPlan('${n.id}',${i},this.value)">
      <option value="" disabled ${hasPlan?'':'selected'}>${esc(prior||'选择已有方案或新建方案')}</option>
      ${planSelectOpts(selected,state.pathway,route)}<option value="__new">＋ 新建方案</option>
    </select></label>
    ${extra}${queuedTemplateHTML(state.pathway.id,n.stage,key,e)}
  </section>`;
}
const netPreviewOpen=new Map();
function netJumpNode(id){
 const node=document.querySelector('[data-net-preview-node="'+id+'"]');
 if(!node)return;
 const row=node.closest('.pz-stage');
 if(row)setStageView(row,'pinned');
 for(let parent=node.parentElement;parent;parent=parent.parentElement){
   if(parent.tagName==='DETAILS')parent.open=true;
 }
 node.focus({preventScroll:true});node.scrollIntoView({block:'center'});
}
function netCommonCondition(groups,format){
 const wrap=groups.length>1;
 return groups.map(a=>{
  const t=a.map(format).join(' 且 ');
  return wrap&&a.length>1?'（'+t+'）':t;
 }).join(' 或 ');
}
function netFriendlyGuard(e){
 if(e.stageCriterion)return e.stageCriterion;
 return netCommonCondition(e.groups,r=>{
  const name=netSourceLabel(r.field,true)||'所选指标';
  const op=comparisonOperator(r);
  return [name,op==='等于'?'为':op==='不等于'?'不为':op,r.value.trim()].join(' ');
 });
}
function netPreviewDetails(key,content,label='核对细节'){
 return `<details class="net-audit" data-net-audit="${key}" ${netPreviewOpen.get(key)?'open':''} ontoggle="netPreviewOpen.set(this.dataset.netAudit,this.open)"><summary>${label}</summary><div class="net-audit-body">${content}</div></details>`;
}
// 用路径顺序定位每个阶段的入口，跨阶段只显示跳转，同一节点只在所属行展示详情。
function netPathOrder(){
 const ordered=[],seen=new Set(),stack=[netNode(net().entry)];
 function visitStack(){
  while(stack.length){
   const n=stack.pop();
   if(!n||seen.has(n.id)||!netStage(n.stage))continue;
   seen.add(n.id);ordered.push(n);
   for(const edge of netEdgeRows(n).reverse())if(!edge.bad)stack.push(netNode(edge.to));
  }
 }
 visitStack();
 // 纯阶段连接可以经过没有临床节点的阶段。抵达已有阶段时，从其本地入口开始显示。
 if(state.pathway.stageLinks?.length&&ordered.length){
   const links=stageConnections(state.pathway).filter(x=>x.type!=='条件分支'||x.criterion);
   const reachable=new Set(ordered.map(n=>n.stage));
   for(const id of reachable)for(const x of links)if(x.from===id)reachable.add(x.to);
   for(const stage of new Set(state.pathway.stageLinks.filter(x=>reachable.has(x.from)&&reachable.has(x.to)).map(x=>x.to))){
     const members=net().nodes.filter(n=>n.stage===stage);
     const nonRoots=new Set(members.flatMap(n=>netEdgeRows(n).filter(e=>!e.bad&&e.kind!=='返回复评').map(e=>e.to)));
     stack.push(...members.filter(n=>!nonRoots.has(n.id)).reverse());visitStack();
   }
 }
 return ordered;
}
function stagePlanOutcomes(node,edges){
  return node.type==='决策点'&&edges.length>0&&edges.every(edge=>{
    const target=netNode(edge.to);
    return !edge.bad&&edge.kind==='条件分支'&&target?.stage===node.stage&&target.plan;
  });
}
function stageResultText(edge){return (edge.friendly||edge.criterion||edge.text).replace(/^评估结论\s*为\s*/,'')}
function netPreview(stageId='',ordered=[],route=null){
 const editing=netNode(editingBranchNode);
 if(editing&&focusedBranchIndex!==null&&editing.edges[focusedBranchIndex]){
   if(stageId&&editing.stage!==stageId)return '';
   const direct=stageId&&editing.edges.length===1&&editing.edges[0].type==='条件分支';
   return `<section data-net-preview-node="${editing.id}"><div class="path-bar"><b>${esc(netLabel(editing))} · ${direct?'编辑适用条件':'编辑条件分支'}</b></div>
     <div data-branch-editor="${editing.id}">${netBranchEditor(editing,editing.edges[focusedBranchIndex],focusedBranchIndex,route)}</div>
     <div class="branch-error" role="alert" data-branch-error>${esc(branchEditError)}</div>
     <div class="branch-editor-actions">
       <button type="button" class="mini-btn" onclick="cancelNodeBranches('${editing.id}')">取消</button>
       <button type="button" class="mini-btn primary" onclick="saveNodeBranches('${editing.id}')">保存分支</button>
     </div></section>`;
 }
 const start=netNode(net().entry);
 let picker='';
 if(!start||!netStage(start.stage)){
   const options=net().nodes.filter(n=>netStage(n.stage)).map(n=>[n.id,n.id+' · '+netLabel(n)]);
   picker=`<label>治疗起点<select class="sel" onchange="net().entry=this.value;render()">${netOptions(options,'','请选择起点')}</select></label>`;
   if(!stageId)return picker+state.pathway.stages.filter(s=>net().nodes.some(n=>n.stage===s.id)).map(s=>stageMissingHTML(state.pathway,s,true)).join('');
   if(stageId!==state.pathway.stages[0]?.id)picker='';
 }
 const seen=new Set(),shownStages=new Set();
 function walk(n,depth=0,hideTitle=false,fromStage='',branchDepth=0,hidePlan=false){
  if(stageId&&n.stage!==stageId)return `<button type="button" class="mini-btn path-link net-ref" onclick="netJumpNode('${n.id}')"><span data-linked-stage="${n.stage}">${esc(netStage(n.stage).name||n.stage)}</span> · ${esc(netLabel(n))} ↗</button>`;
  if(seen.has(n.id))return `<button type="button" class="mini-btn path-link net-ref" onclick="netJumpNode('${n.id}')">↪ 查看已有节点${hideTitle?'':'：'+esc(netLabel(n))}</button>`;
  seen.add(n.id);
  const stage=netStage(n.stage);
  const missing=stageId||shownStages.has(stage.id)?'':stageMissingHTML(state.pathway,stage);
  shownStages.add(stage.id);
  const rows=netEdgeRows(n);
  const direct=stageId&&rows.length===1&&!rows[0].bad&&rows[0].kind==='条件分支';
  const choices=stageId&&(direct||stagePlanOutcomes(n,rows));
  const rendered=rows.map((x,i)=>{
   const key='edge-'+n.id+'-'+i,branchKey='view-'+n.id+'-'+i;
   const canEditBranch=n.type==='决策点'&&x.edgeIndex!==undefined&&n.edges[x.edgeIndex]?.type==='条件分支';
   if(x.bad)return `<div class="net-warning">有一条${esc(x.kind)}待补完整。${canEditBranch?` <button type="button" class="mini-btn" onclick="editNodeBranches('${n.id}',false,${x.edgeIndex})">补全</button> <button type="button" class="mini-btn danger" onclick="removeNodeBranch('${n.id}',${x.edgeIndex})">移除</button>`:''}${netPreviewDetails(key,esc(x.text)+(x.basis?' · '+esc(x.basis):''))}</div>`;
   const dest=netNode(x.to),condition=x.kind==='条件分支';
   const extras=(condition||x.timing||x.basis||x.criterion)?netPreviewDetails(key,
    `${direct?'':'<div><b>关系：</b>'+esc(x.kind)+'</div>'}${condition?`<div><b>完整条件：</b>${esc(x.text)}</div>`:''}
    ${x.criterion&&!condition?`<div>${esc(x.criterion)}</div>`:''}
    ${x.timing?`<div><b>时机／间隔：</b>${esc(x.timing)}</div>`:''}${x.basis?`<div><b>依据：</b>${esc(x.basis)}</div>`:''}`,
    condition?'核对完整条件和依据':(x.timing?'查看间隔与依据':'查看关系依据')):'';
   const rowActions=canEditBranch&&editingBranchNode!==n.id?`<div class="branch-row-actions"><button type="button" class="mini-btn" onclick="editNodeBranches('${n.id}',false,${x.edgeIndex})">${direct?'编辑适用条件':'编辑此分支'}</button><button type="button" class="mini-btn danger" onclick="removeNodeBranch('${n.id}',${x.edgeIndex})">移除</button></div>`:'';
   if(condition){
    const local=canEditBranch&&dest.stage===n.stage&&dest.type==='具体方案';
    const drop=local?' data-plan-branch="'+nodePlanKey(n.id,x.edgeIndex)+'"':'';
    const extra=n.edges[x.edgeIndex]?.extraPlans||[];
    const inline=stageId&&local;
    const link=id=>`<span class="pz-ref" data-branch-plan="${esc(id)}">${planUseButton(state.pathway,stage,nodePlanKey(n.id,x.edgeIndex),id)}</span>`;
    const additional=inline?extra.map(link).join(' '):extra.map(pid=>`<span data-branch-plan="${esc(pid)}">、${esc(pid)} <span data-stage-plan-name="${esc(pid)}">${esc(stagePlanName(pid,state.plans.find(p=>p.id===pid)))}</span></span>`).join('');
    if(direct)return `<div class="stage-direct-result"${drop}${dest.plan?' data-branch-plan="'+esc(dest.plan)+'"':''}>
      <div class="pz-stage-field"><span>适用条件</span><strong>${esc(stageResultText(x))}</strong>${pathRef(n.ref)}</div>
      ${dest.plan||extra.length?`<div class="pz-stage-field"><span>方案</span>${inline?[dest.plan,...extra].filter(Boolean).map(link).join(' '):pathPlanLinks({plans:[dest.plan,...extra].filter(Boolean)})}</div>`:''}${rowActions}${extras}
      ${walk(dest,depth+1,Boolean(dest.plan),n.stage,branchDepth+1,true)}</div>`;
    const open=netPreviewOpen.get(branchKey)??(!choices&&branchDepth<1);
    const result=choices?stageResultText(x):x.friendly||'满足已标条件';
    const target=inline&&dest.plan?link(dest.plan):choices?esc(dest.plan)+' <span data-stage-plan-name="'+esc(dest.plan)+'">'+esc(stagePlanName(dest.plan,state.plans.find(p=>p.id===dest.plan)))+'</span>':esc(dest.plan?dest.plan+' · '+netLabel(dest):netLabel(dest));
   const flags=x.timing?'<span class="net-small-tag">有时点要求</span>':'';
    return `<details class="net-branch-view${stageId&&!choices?' stage-branch-detail':''}"${drop} data-net-branch="${branchKey}" ${open?'open':''} ontoggle="netPreviewOpen.set(this.dataset.netBranch,this.open)"><summary>
     <span>${choices?'':stageId?'<span class="stage-condition-note">若</span> ':'<span class="net-if">若</span> '}${esc(result)}</span> <span class="net-arrow">→</span> <b${dest.plan?' data-branch-plan="'+esc(dest.plan)+'"':''}>${target}${additional}${flags}</b></summary>
     <div class="net-inner">${rowActions}${extras}${depth>=12?`<button type="button" class="mini-btn path-link" onclick="netJumpNode('${x.to}')">继续查看节点</button>`:walk(dest,depth+1,true,n.stage,branchDepth+1,Boolean(inline))}</div>
    </details>`;
   }
   const peer=stageId&&x.parallel;
   const hint=x.kind==='序贯'?'下一步':'返回复评';
   const connector=peer&&x.kind==='序贯'?'':`<div class="net-connector${x.kind==='序贯'?' stage-sequence-note':''}"><span aria-hidden="true">↓</span> ${hint}</div>`;
   return `<div class="net-line-step">${connector}
    ${extras}${depth>=12?`<button type="button" class="mini-btn path-link" onclick="netJumpNode('${x.to}')">继续查看 ${esc(netLabel(dest))}</button>`:walk(dest,depth+1,false,n.stage,branchDepth)}</div>`;
  }).join('');
  const isNewStage=!stageId&&fromStage!==n.stage;
  const editingAll=editingBranchNode===n.id;
  return `<div class="net-main-node" tabindex="-1" data-net-preview-node="${n.id}">
    ${isNewStage?`<div class="net-preview-stage"><b>${esc(stage.name||'未命名阶段')}</b>${stage.status?`<span class="net-small-tag ${stage.status==='当前'?'net-current':''}">${esc(stage.status)}</span>`:''}</div>`:''}
    ${!hideTitle&&!direct?`<div class="net-stage-title"><b>${esc(netLabel(n))}</b>${n.type==='决策点'?'<span class="net-small-tag">决策点</span>':''}${pathRef(n.ref)}</div>`:''}
    ${n.plan&&!hidePlan?pathPlanLinks({plans:[n.plan]}):''}
    ${direct?rendered:choices?`<section class="stage-outcomes" aria-label="条件分支"><div class="stage-outcome-title">条件分支</div><div class="stage-outcome-columns"><span>如果评估结果为</span><span>则进入方案</span></div>${rendered}</section>`:''}
    ${n.type==='决策点'&&!editingAll?`<div class="path-actions"><button type="button" class="mini-btn" onclick="editNodeBranches('${n.id}',true)">＋ 添加分支</button>
    ${!direct&&rows.length?`<button type="button" class="mini-btn" aria-expanded="false" onclick="editNodeBranches('${n.id}')">编辑全部分支</button>`:''}</div>`:''}
    ${editingAll?`<div data-branch-editor="${n.id}">${n.edges.map((e,i)=>e.type==='条件分支'?netBranchEditor(n,e,i,route):'').join('')}</div>
    <div class="branch-error" role="alert" data-branch-error>${esc(branchEditError)}</div>
    <div class="branch-editor-actions">
      <button type="button" class="mini-btn" onclick="editNodeBranches('${n.id}',true)">＋ 添加分支</button>
      <button type="button" class="mini-btn" onclick="cancelNodeBranches('${n.id}')">取消</button>
      <button type="button" class="mini-btn primary" onclick="saveNodeBranches('${n.id}')">保存全部</button>
    </div>`:''}
    ${missing}${choices?'':rendered}</div>`;
 }
 const main=stageId?ordered.filter(n=>n.stage===stageId).map(n=>seen.has(n.id)?'':walk(n)).join(''):walk(start);
 const unused=net().nodes.filter(n=>(stageId?n.stage===stageId:netStage(n.stage))&&!seen.has(n.id));
 const other=unused.map(n=>seen.has(n.id)?'':walk(n)).join('');
 return picker+main+(other?(stageId?other:`<details class="path-stage"><summary>未接入当前治疗计划的节点</summary>${other}</details>`):'');
}
function netSnapshotOpen(){
 document.querySelectorAll('[data-net-audit],[data-net-branch]').forEach(el=>netPreviewOpen.set(el.dataset.netAudit||el.dataset.netBranch,el.open));
}
function netRefresh(){
 // 输入中的表单位于路径图内，完成编辑时再重绘该图，以保留焦点和光标。
 netSnapshotOpen();
 const ordered=netPathOrder();
 document.querySelectorAll('[data-net-preview]').forEach(el=>{
   if(!el.querySelector('[data-branch-editor]'))el.innerHTML=netPreview(el.dataset.netPreview,ordered);
 });
 const lane=document.querySelector('.pz-lane[data-review-list]');
 if(lane&&state.paths.includes(state.pathway)){
   const route=stageRouteHeadings(state.pathway);
   syncStageRowOrder(lane,state.pathway,route);
   lane.querySelectorAll('.pz-stage').forEach(syncStagePlanRefs);
   // 由 React 按稳定的方案编号更新清单，避免直接移动正在编辑的表单。
   refreshPlanBranchViews();
 }
}
function openPlanStage(pid,sid){
  if(!gapStage(pid,sid))return;
  if(!canStartDecisionEdit())return;
  activeGapBranch=null;activeStageBranchPicker=null;clearBranchEditState();
  state.activePath=pid;uiOpen.pathZone=true;pinPathStage(pid,sid);render();
  const row=document.getElementById(stageRowId(pid,sid));
  (row.querySelector('button.pz-stage-toggle')||row.querySelector('.pz-sn-inp')).focus({preventScroll:true});
  row.scrollIntoView({block:'start'});
}
function openPlanCard(id,edit=false,pid='',sid='',key='',inList=false){
  const active=state.paths.find(p=>p.id===state.activePath)||state.paths[0];
  const places=planUsesById().get(id)||[];
  const use=pid?places.find(u=>u.path.id===pid&&u.stage.id===sid&&u.key===key):
    places.find(u=>u.path===active&&u.stage.id===planView?.sid&&u.key===planView.key)||
    places.find(u=>u.path===active)||places[0];
  if(pid&&!use){toast('方案引用已变更，请重新选择');return;}
  if(use?.key&&!use.draft&&(activeGapBranch?.pid===use.path.id||editingBranchNode&&use.path===state.pathway)){
    toast('请先保存或取消正在编辑的分支，再查看其他结果');return;
  }
  // 从下方列表展开只切换同一张卡的显示位置，保持治疗阶段原来的折叠状态。
  if(use&&!inList){
    state.activePath=use.path.id;
    pinPathStage(use.path.id,use.stage.id);
    uiOpen.pathZone=true;
  }
  planView={id,pid:use?.path.id||'',sid:use?.stage.id||'',key:use?.key||'',inList:inList||!use};
  if(edit)uiOpen['attributes-'+id]=true;
  render();
  const card=document.getElementById('card-'+id);
  if(!card)return;
  const target=edit?card.querySelector('.rx-name-inp'):card.querySelector('[data-close-plan]');
  target?.focus({preventScroll:true});
  card.scrollIntoView({block:'nearest',behavior:'instant'});
}
