// 第三页的阶段关系。既有节点连线保留原对象；纯阶段连接不需要为医生创建虚构的治疗节点。
// 单去向表示进入条件，多去向时按结果分支显示。
const stageRelationTypes={
  '序贯':'接着进行','条件分支':'按条件进入','返回复评':'返回复评'
};
const stageRelationDrafts=new WeakMap();

function initializeStageLinks(path){
  if(path.stageLinks)return;
  // 原模板按阶段顺序表示路径，间隔记录在前一阶段。空白路径之后新增的阶段由医生显式连接。
  path.stageLinks=path.network?[]:path.stages.slice(1).map((stage,i)=>({
    from:path.stages[i].id,to:stage.id,type:'序贯',timing:path.stages[i].gap||''
  }));
}

function stageConnections(path){
  const rows=path.stageLinks.map(edge=>({from:edge.from,to:edge.to,type:edge.type,edge}));
  const nodes=new Map((path.network?.nodes||[]).map(n=>[n.id,n]));
  for(const node of nodes.values()){
    for(const edge of node.edges){
      const dest=nodes.get(edge.to);
      const kind=edge.type;
      if(dest&&dest.stage!==node.stage&&Object.hasOwn(stageRelationTypes,kind)){
        rows.push({from:node.stage,to:dest.stage,type:kind,edge,node});
      }
    }
  }
  return rows.map(row=>({...row,criterion:row.edge.stageCriterion||
    (row.type==='条件分支'&&row.edge.groups?.length?netGuard(row.edge):''),
    timing:row.edge.timing||'',parallel:Boolean(row.edge.parallel)&&row.type!=='返回复评'}));
}

function forwardSources(links,sid){
  return new Set(links.filter(x=>x.to===sid&&x.type!=='返回复评').map(x=>x.from));
}
function tidyStageGroups(path){
  const links=stageConnections(path);
  for(const stage of path.stages){
    const incomingCount=forwardSources(links,stage.id).size;
    if(incomingCount<2)delete stage.join;
    if(incomingCount>0)delete stage.parallelStart;
    const peers=links.filter(x=>x.from===stage.id&&x.parallel);
    if(new Set(peers.map(x=>x.to)).size<2)for(const peer of peers)delete peer.edge.parallel;
  }
  const rootPeers=path.stages.filter(s=>s.parallelStart&&!forwardSources(links,s.id).size);
  if(rootPeers.length<2)for(const stage of path.stages)delete stage.parallelStart;
}
function stageLinkLabel(path,id){
  return '<span data-linked-stage="'+esc(id)+'">'+esc(path.stages.find(s=>s.id===id)?.name||id)+'</span>';
}
// 单一去向的结果是目标阶段的进入条件；存在其他正向连接时才有可选分支。
function stageHasAlternative(link,links){
  return link.type==='条件分支'&&links.some(other=>other!==link&&other.from===link.from&&other.type!=='返回复评');
}
// 序号已表达先后与并列，摘要只补充序号无法表达的条件、复评和间隔。
function stageLinkNotes(path,stage,links){
  const notes=[];
  for(const x of links){
    if(x.type==='序贯'){
      if(x.to===stage.id&&x.timing)notes.push('间隔 '+esc(x.timing));
      continue;
    }
    if(x.to===stage.id){
      const source=stageLinkLabel(path,x.from),timing=x.timing?' · '+esc(x.timing):'';
      if(x.type==='返回复评')notes.push('由'+source+'返回复评'+(x.criterion?'（'+esc(x.criterion)+'）':'')+timing);
      else{
        const branched=stageHasAlternative(x,links);
        const label=branched?'由'+source+'按条件进入':'满足条件';
        notes.push('<span class="'+(branched?'stage-condition-note stage-condition-in':'stage-sequence-note')+'">'+label+' · '+esc(x.criterion||'待填写')+timing+'</span>');
      }
    }
    if(x.from===stage.id){
      const target=stageLinkLabel(path,x.to);
      if(x.type==='返回复评')notes.push('返回复评 → '+target);
      else if(stageHasAlternative(x,links))notes.push('<span class="stage-condition-note">'+(x.criterion?'若 '+esc(x.criterion):'条件待填写')+' → '+target+'</span>');
      else notes.push('<span class="stage-sequence-note">满足条件后 → '+target+'</span>');
    }
  }
  if(stage.join==='any'&&forwardSources(links,stage.id).size>1)notes.unshift('任一上游完成即可汇合');
  return [...new Set(notes)].join('；');
}

function startStageRelationEdit(pid,sid,targetId){
  const path=state.paths.find(p=>p.id===pid),stage=gapStage(pid,sid);
  if(!stage)return;
  editingBranchNode='';focusedBranchIndex=null;activeGapBranch=null;
  if(!stageRelationDrafts.has(stage)){
    const originals=stageConnections(path).filter(x=>x.from===sid);
    stageRelationDrafts.set(stage,{originals,rows:originals.map(x=>({...x})),join:stage.join||'',error:''});
  }
  pinPathStage(pid,sid);render();
  const editor=document.getElementById(stageRowId(pid,sid)).querySelector('[data-stage-relation-editor]');
  const target=targetId&&Array.from(editor.querySelectorAll('[aria-label="连接阶段"]')).find(el=>el.value===targetId);
  (target||editor).focus({preventScroll:!targetId});
}
function finishStageRelationEdit(pid,sid){
  stageRelationDrafts.delete(gapStage(pid,sid));render();
  document.getElementById(stageRowId(pid,sid))?.querySelector('.pz-stage-toggle')?.focus({preventScroll:true});
}
function changeStageRelation(pid,sid,index,key,value){
  const draft=stageRelationDrafts.get(gapStage(pid,sid));if(!draft)return;
  if(draft.error){
    draft.error='';
    document.getElementById(stageRowId(pid,sid)).querySelector('[data-stage-error]').textContent='';
  }
  if(key==='add')draft.rows.push({from:sid,to:'',type:'序贯',criterion:'',timing:'',parallel:false});
  else if(key==='remove')draft.rows.splice(index,1);
  else if(key==='join')draft.join=value;
  else{
    const row=draft.rows[index];row[key]=value;
    if(key==='type'){
      row.criterion='';
      if(value==='返回复评')row.parallel=false;
    }
  }
  if(!['add','remove','type'].includes(key))return;
  render();
  const editor=document.getElementById(stageRowId(pid,sid)).querySelector('[data-stage-relation-editor]');
  const fields=editor.querySelectorAll(key==='type'?'[aria-label="关系方式"]':'[aria-label="连接阶段"]');
  (fields[key==='add'?fields.length-1:Math.min(index,fields.length-1)]||editor).focus({preventScroll:true});
}
function relationError(path,links,rows,sid){
  const exists=new Set(path.stages.map(s=>s.id));
  for(const [i,r] of rows.entries()){
    const prefix='第 '+(i+1)+' 条连接：';
    if(!exists.has(r.to)||r.to===sid)return prefix+'请选择其他阶段。';
    if(r.type==='条件分支'&&!r.criterion.trim())return prefix+'请填写进入条件或前置要求。';
    if(r.type==='条件分支'&&isWaitingForResult(r.criterion))return prefix+'请填写明确的达标要求或已获得的结果，待回时保留待定。';
    if(rows.slice(0,i).some(x=>x.to===r.to&&x.type===r.type&&x.criterion.trim()===r.criterion.trim()))return prefix+'与已有连接重复。';
  }
  const next=new Map(path.stages.map(s=>[s.id,[]]));
  for(const link of links)if(link.type!=='返回复评'&&next.has(link.from))next.get(link.from).push(link.to);
  function reaches(start,target){
    const seen=new Set(),stack=[start];
    while(stack.length){
      const id=stack.pop();if(id===target)return true;
      if(!seen.has(id)){seen.add(id);stack.push(...(next.get(id)||[]))}
    }
    return false;
  }
  if(rows.some(x=>x.type!=='返回复评'&&reaches(x.to,sid)))return '这条连接会形成循环。如果要回到前面的阶段，请选「返回复评」。';
  const peers=rows.filter(r=>r.parallel);
  if(peers.length&&new Set(peers.map(r=>r.to)).size<2)return '并列决策至少需要两个不同的去向。';
  for(const source of exists){
    const targets=[...new Set(links.filter(x=>x.from===source&&x.parallel).map(x=>x.to))];
    if(targets.some(a=>targets.some(b=>a!==b&&reaches(a,b))))return '并列的阶段之间已有先后依赖，请先调整相应连接。';
  }
  return '';
}
function saveStageRelations(pid,sid){
  const path=state.paths.find(p=>p.id===pid),stage=gapStage(pid,sid),draft=stageRelationDrafts.get(stage);
  if(!draft)return;
  const all=stageConnections(path),current=all.filter(x=>x.from===sid);
  const unchanged=current.length===draft.originals.length&&draft.originals.every(o=>current.some(x=>
    x.edge===o.edge&&x.type===o.type&&x.to===o.to&&x.criterion===o.criterion&&x.timing===o.timing&&x.parallel===o.parallel));
  const others=all.filter(x=>x.from!==sid);
  // 时间轴管理先后和并列。高级设置补充连接的条件、间隔及复评，不再维护另一套并列标记。
  const phases=treatmentStages(),places=treatmentLocations(phases);
  const problem=alignTaskConnections(places,pid,sid,draft.rows);
  const error=unchanged?problem||relationError(path,[...others,...draft.rows],draft.rows,sid):'原连接已变更，请取消并重新打开编辑。';
  if(error){
    draft.error=error;
    const el=document.getElementById(stageRowId(pid,sid)).querySelector('[data-stage-error]');el.textContent=error;return;
  }
  applyStageRelations(path,stage,current,draft.rows,draft.join);
  state.treatmentStages=phases;
  finishStageRelationEdit(pid,sid);
}
function applyStageRelations(path,stage,current,rows,join){
  for(const old of current){
    const kept=rows.find(x=>x.edge===old.edge);
    if(!kept||(old.node&&kept.to!==old.to)){
      const list=old.node?old.node.edges:path.stageLinks;
      list.splice(list.indexOf(old.edge),1);
    }
  }
  for(const row of rows){
    const old=current.find(x=>x.edge===row.edge);
    const bound=old?.node&&old.to===row.to;
    let edge=old?.edge;
    if(!old||(old.node&&!bound)){
      // 改选整个阶段时不猜测其中的临床节点。沿用连接的依据及未修改的结构化条件。
      edge={from:stage.id,to:row.to};
      if(old?.edge.basis)edge.basis=old.edge.basis;
      if(old&&row.criterion===old.criterion&&row.type===old.type){
        if(old.edge.groups?.length)edge.groups=structuredClone(old.edge.groups);
        if(old.edge.stageCriterion)edge.stageCriterion=old.edge.stageCriterion;
      }
      path.stageLinks.push(edge);
    }
    if(!bound)edge.to=row.to;
    edge.type=row.type;edge.timing=row.timing.trim();
    if(row.parallel)edge.parallel=true;else delete edge.parallel;
    if(!old||row.criterion!==old.criterion||row.type!==old.type){
      if(edge.groups)edge.groups=[];
      edge.stageCriterion=row.criterion.trim();
    }
    if(bound&&(row.type!==old.type||row.criterion!==old.criterion))edge.stageManaged=true;
  }
  if(join)stage.join=join;else delete stage.join;
  tidyStageGroups(path);
}
function stageRelationSummary(path,stage,links){
  const incoming=links.filter(x=>x.to===stage.id&&(x.type!=='序贯'||x.timing));
  const outgoing=links.filter(x=>x.from===stage.id&&x.type!=='序贯');
  const showJoin=forwardSources(links,stage.id).size>1&&(stage.join==='any'||incoming.some(x=>x.type==='条件分支'));
  if(!incoming.length&&!outgoing.length&&!showJoin)return '';
  const editFn=typeof openStageRelations==='function'?'openStageRelations':'startStageRelationEdit';
  const label=id=>stageLinkLabel(path,id);
  const joinRow=showJoin
    ?`<div class="stage-link-summary-row"><span class="stage-link-tag">汇合方式</span><span>${stage.join==='all'?'全部上游完成后汇合':stage.join==='any'?'任一上游完成即可汇合':'汇合方式待选择'}</span></div>`:'';
  const inRows=incoming.map(x=>{
    const timing=x.timing?'<span class="stage-link-timing"> · '+esc(x.timing)+'</span>':'';
    const editBtn=`<button type="button" class="mini-btn" title="到上游阶段修改" onclick="${editFn}('${esc(path.id)}','${esc(x.from)}','${esc(stage.id)}')">修改 ↗</button>`;
    if(x.type==='条件分支'){
      const branched=stageHasAlternative(x,links);
      const cls=branched?'stage-condition-note':'stage-sequence-note';
      const lead=branched?'由 '+label(x.from)+' 按条件进入':'满足条件';
      return `<div class="stage-link-summary-row"><span class="stage-link-tag ${cls}">进入条件</span><span class="stage-link-text">${lead}：<strong>${esc(x.criterion||'条件待填写')}</strong>${timing}</span>${editBtn}</div>`;
    }
    if(x.type==='返回复评'){
      const cond=x.criterion?'（'+esc(x.criterion)+'）':'';
      return `<div class="stage-link-summary-row"><span class="stage-link-tag">返回复评</span><span class="stage-link-text">由 ${label(x.from)} 返回复评${cond}${timing}</span>${editBtn}</div>`;
    }
    return `<div class="stage-link-summary-row"><span class="stage-link-tag">间隔</span><span class="stage-link-text">${label(x.from)} · ${esc(x.timing)}</span>${editBtn}</div>`;
  }).join('');
  const outRows=outgoing.map(x=>{
    const timing=x.timing?'<span class="stage-link-timing"> · '+esc(x.timing)+'</span>':'';
    if(x.type==='条件分支'){
      const branched=stageHasAlternative(x,links);
      const cls=branched?'stage-condition-note':'stage-sequence-note';
      const textCls=branched?'stage-link-cond':'stage-sequence-note';
      const text=branched
        ?`<span class="${textCls}">若 <strong>${esc(x.criterion||'条件待填写')}</strong> → ${label(x.to)}</span>`
        :`<span class="${textCls}">满足条件「<strong>${esc(x.criterion||'条件待填写')}</strong>」后 → ${label(x.to)}</span>`;
      return `<div class="stage-link-summary-row"><span class="stage-link-tag ${cls}">${branched?'条件分支':'条件去向'}</span><span class="stage-link-text">${text}${timing}</span></div>`;
    }
    if(x.type==='返回复评'){
      const cond=x.criterion?'（'+esc(x.criterion)+'）':'';
      return `<div class="stage-link-summary-row"><span class="stage-link-tag">返回复评</span><span class="stage-link-text">返回复评 → ${label(x.to)}${cond}${timing}</span></div>`;
    }
    return '';
  }).join('');
  return `<section class="stage-link-summary" data-stage-link-summary aria-label="阶段连接说明">${joinRow}${inRows}${outRows}</section>`;
}
function stageRelationEditor(path,stage,links){
  const args=`'${path.id}','${stage.id}'`,draft=stageRelationDrafts.get(stage);
  if(!draft)return stageRelationSummary(path,stage,links);
  const places=treatmentLocations(),source=places.get(taskKey(path.id,stage.id));
  const targets=path.stages.filter(s=>places.get(taskKey(path.id,s.id)).number!==source.number);
  const rows=draft.rows.map((r,i)=>{
    const set=(key,val='this.value')=>`changeStageRelation(${args},${i},'${key}',${val})`;
    const options=targets.map(s=>
      `<option value="${esc(s.id)}" data-linked-stage="${esc(s.id)}" ${s.id===r.to?'selected':''}>${esc(places.get(taskKey(path.id,s.id)).label)}</option>`).join('');
    const types=Object.entries(stageRelationTypes).map(([k,v])=>
      `<option value="${k}" ${r.type===k?'selected':''}>${v}</option>`).join('');
    const criterionLabel={'条件分支':'进入条件 / 前置要求','返回复评':'复评时机（选填）'}[r.type];
    const criterionPlaceholder=r.type==='条件分支'?'如：完成肾功能复查且达标，或 gBRCA 阳性':'选填复评时机';
    return `<div class="stage-link-row">
      <div class="stage-link-controls">
        <label>关系方式<select class="sel" aria-label="关系方式" onchange="${set('type')}">${types}</select></label>
        <label>连接阶段<select class="sel" aria-label="连接阶段" onchange="${set('to')}"><option value="">请选择阶段</option>${options}</select></label>
        <button type="button" class="mini-btn danger" aria-label="移除第 ${i+1} 条连接" onclick="changeStageRelation(${args},${i},'remove')">移除</button>
      </div>
      <div class="stage-link-fields">
        ${criterionLabel?`<label>${criterionLabel}<input class="inp" aria-label="${criterionLabel}" placeholder="${criterionPlaceholder}" value="${esc(r.criterion)}" oninput="${set('criterion')}"></label>`:''}
        <label>间隔（选填）<input class="inp" aria-label="间隔（选填）" value="${esc(r.timing)}" oninput="${set('timing')}"></label>
      </div>
    </div>`;
  }).join('');
  const sources=[...new Set(links.filter(x=>x.to===stage.id).map(x=>x.from))];
  const incoming=sources.length?`<div class="stage-link-actions"><span class="hint">从这些阶段进入</span>${sources.map(id=>
    `<button type="button" class="mini-btn" title="到来源阶段修改" onclick="startStageRelationEdit('${path.id}','${id}','${stage.id}')">${stageLinkLabel(path,id)} ↗</button>`).join('')}</div>`:'';
  const join=forwardSources(links,stage.id).size>1?`<label class="stage-join">汇合方式
    <select class="sel" aria-label="汇合方式" onchange="changeStageRelation(${args},0,'join',this.value)">
      <option value="">请选择汇合方式</option>
      <option value="all" ${draft.join==='all'?'selected':''}>全部上游完成后继续</option>
      <option value="any" ${draft.join==='any'?'selected':''}>任一上游完成即可继续</option>
    </select></label>`:'';
  return `<section class="stage-link-editor" tabindex="-1" data-stage-relation-editor aria-label="阶段关系">
    <b>阶段关系</b>${incoming}${join}${rows}
    <div class="stage-link-actions">
      <button type="button" class="mini-btn" ${!targets.length?'disabled':''} onclick="changeStageRelation(${args},0,'add')">＋ 添加连接</button>
      ${!targets.length?'<span class="hint">同号阶段并行。设置不同序号后可添加连接。</span>':''}
      <button type="button" class="mini-btn" onclick="saveStageRelations(${args})">保存关系</button>
      <button type="button" class="mini-btn" onclick="finishStageRelationEdit(${args})">取消</button>
    </div><div role="alert" data-stage-error>${esc(draft.error)}</div>
  </section>`;
}
function exportStageConnections(links){
  return links.map(x=>({from:x.from,to:x.to,type:x.type,parallel:x.parallel||undefined,
    criterion:x.criterion||undefined,timing:x.timing||undefined,basis:x.edge.basis||undefined,
    conditions:annotationConditions(x.edge.groups)}));
}
