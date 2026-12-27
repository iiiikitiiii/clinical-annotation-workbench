// 正向连接决定阶段序号。同层沿用医生的排列顺序；返回复评不增加阶段。
function stageListStructure(path,links){
  const stages=path.stages,ids=new Set(stages.map(s=>s.id));
  const children=new Map(),upstream=new Map(),parallel=new Map();
  for(const link of links){
    if(link.type==='返回复评'||!ids.has(link.from)||!ids.has(link.to))continue;
    if(!upstream.has(link.to))upstream.set(link.to,new Set());
    upstream.get(link.to).add(link.from);
    if(!children.has(link.from))children.set(link.from,new Set());
    children.get(link.from).add(link.to);
    if(link.parallel){
      if(!parallel.has(link.from))parallel.set(link.from,new Set());
      parallel.get(link.from).add(link.to);
    }
  }
  const groups=new Map(),member=new Map();
  const rootPeers=stages.filter(s=>s.parallelStart&&!upstream.has(s.id)).map(s=>s.id);
  if(rootPeers.length>=2){
    groups.set('__root__',rootPeers);
    for(const id of rootPeers)member.set(id,'__root__');
  }
  for(const [from,targets] of parallel){
    const peers=stages.filter(s=>targets.has(s.id)&&upstream.get(s.id).size===1).map(s=>s.id);
    if(peers.length<2)continue;
    groups.set(from,peers);
    for(const id of peers)member.set(id,from);
  }
  const entry=path.network?.nodes.find(n=>n.id===path.network.entry)?.stage;
  const remaining=new Map([...upstream].map(([id,parents])=>[id,parents.size]));
  const firstDraft=!upstream.size&&!entry&&rootPeers.length<2?stages[0]?.id:null;
  let ready=stages.filter(s=>!upstream.has(s.id)&&(children.has(s.id)||s.id===entry||s.id===firstDraft||member.get(s.id)==='__root__')).map(s=>s.id);
  const levels=new Map();
  for(let number=1;ready.length;number++){
    const next=[];
    for(const id of ready){
      levels.set(id,number);
      for(const child of children.get(id)||[]){
        const left=remaining.get(child)-1;remaining.set(child,left);
        if(!left)next.push(child);
      }
    }
    ready=next;
  }
  // 无连接的草稿、正向环及受其阻塞的行保留在列表中，等关系明确后再编号。
  const phases=[],pending=[];
  for(const stage of stages){
    const number=levels.get(stage.id);
    if(number===undefined)pending.push(stage);
    else (phases[number-1]??=[]).push(stage);
  }
  const peerPhaseMembers=new Set();
  for(const phase of phases){
    const parent=member.get(phase[0].id);
    if(phase.length>1&&parent!==undefined&&phase.every(s=>member.get(s.id)===parent)){
      for(const stage of phase)peerPhaseMembers.add(stage.id);
    }
  }
  // 同层的条件去向不等于并列。只有明确并列的方向共用序号，未连接的新增行也各有一个可编辑序号。
  const numbered=[],numbers=new Map();
  const positions=new Map(stages.map((s,i)=>[s.id,i]));
  const forward=links.filter(l=>l.type!=='返回复评');
  const simple=forward.every(l=>l.type==='序贯');
  const inOrder=simple&&forward.every(l=>positions.get(l.from)<positions.get(l.to));
  const buckets=new Map(),nonParallel=new Set(forward.filter(l=>!l.parallel).map(l=>l.to));
  for(const stage of inOrder?stages:phases.flat().concat(pending)){
    const parents=upstream.get(stage.id);
    const peerKey=parents?.size&&!nonParallel.has(stage.id)
      ?JSON.stringify([...parents].sort()):member.get(stage.id);
    if(peerKey!==undefined&&buckets.has(peerKey)){
      buckets.get(peerKey).push(stage);
    }else{
      const group=[stage];numbered.push(group);
      if(peerKey!==undefined)buckets.set(peerKey,group);
    }
  }
  numbered.forEach((group,i)=>group.forEach(s=>numbers.set(s.id,i+1)));
  return {phases,pending,order:numbered.flat(),numbered,numbers,simple,groups,member,peerPhaseMembers,upstream,children};
}

// 分叉的每个去向占一个缩进层级。单一去向的条件门槛留在主线，汇合行回到所有上游共有的层级，页内排版不改写病例顺序。
function stageBranchRows({phases,pending,upstream,children,simple,order,numbers},links){
  if(simple)return order.map(stage=>({stage,depth:0,number:numbers.get(stage.id)}));
  const root=[],trails=new Map(),branches=new Map();
  const branchedTargets=new Set(links.filter(link=>stageHasAlternative(link,links)).map(link=>link.to));
  for(const phase of phases){
    for(const stage of phase){
      const parents=Array.from(upstream.get(stage.id)||[]);
      let trail=parents.length?trails.get(parents[0]):[root];
      for(const parent of parents.slice(1)){
        const other=trails.get(parent);
        const split=trail.findIndex((level,i)=>level!==other[i]);
        if(split>=0)trail=trail.slice(0,split);
      }
      if(parents.length===1&&(branchedTargets.has(stage.id)||children.get(parents[0]).size>1)){
        const owner=parents[0],branch=[];
        if(!branches.has(owner))branches.set(owner,[]);
        branches.get(owner).push(branch);
        trail=[...trail,branch];
      }
      trails.set(stage.id,trail);
      trail.at(-1).push(stage);
    }
  }
  const rows=[];
  function append(stages,depth){
    for(const stage of stages){
      rows.push({stage,depth,number:numbers.get(stage.id)});
      for(const branch of branches.get(stage.id)||[])append(branch,depth+1);
    }
  }
  append(root,0);
  for(const stage of pending)rows.push({stage,depth:0,number:numbers.get(stage.id)});
  return rows;
}

function stageLayoutSnapshot(path){
  return {stages:path.stages.slice(),links:path.stageLinks.slice(),joins:path.stages.map(s=>s.join),
    parallelStarts:path.stages.map(s=>Boolean(s.parallelStart)),
    entry:path.network?.entry,nodes:(path.network?.nodes||[]).map(node=>[node,node.edges.slice()])};
}
function stageLayoutSignature(path){
  return JSON.stringify([path.stages.map(s=>[s.id,s.join,Boolean(s.parallelStart)]),path.stageLinks,path.network?.entry,
    path.network?.nodes.map(n=>[n.id,n.stage,n.edges])]);
}

// 相邻两组之间按阶段 ID 接续。已有条件、间隔、依据和节点连线不能随重排被悄悄删除或改绑。
function planNumberedStages(base,groups){
  const order=groups.flat(),rows=base.filter(r=>r.type==='返回复评');
  const rootParallel=new Set(groups[0].length>1?groups[0].map(s=>s.id):[]);
  const joins=new Map(),keep=new Set(rows);
  for(let i=1;i<groups.length;i++){
    const previous=groups[i-1],parallel=groups[i].length>1;
    for(const stage of groups[i]){
      if(previous.length>1)joins.set(stage.id,stage.join||'all');
      for(const parent of previous){
        const from=parent.id,to=stage.id;
        const current=base.find(r=>r.from===from&&r.to===to&&r.type!=='返回复评');
        if(current){
          keep.add(current);
          rows.push({...current,parallel});
        }else rows.push({from,to,type:'序贯',criterion:'',timing:'',parallel});
      }
    }
  }
  if(base.some(r=>!keep.has(r)&&(r.node||r.type!=='序贯'||r.timing||r.criterion||r.edge.basis||r.edge.groups?.length))){
    return {error:'调整会改变已标注的条件、间隔或依据，请先核对相关阶段的标注。'};
  }
  return {base,rows,order,rootParallel,joins};
}
function applyStageLayout(path,change){
  if(change.error)throw new Error(change.error);
  function materialize(r,old,nodeBound){
    const edge={...r.edge,type:r.type};
    if(!nodeBound){edge.from=r.from;edge.to=r.to}
    if(r.parallel)edge.parallel=true;else delete edge.parallel;
    if(!old||old.type!==r.type||old.criterion!==r.criterion){
      edge.stageCriterion=r.criterion;edge.groups=[];
      if(nodeBound)edge.stageManaged=true;
    }
    return edge;
  }
  // 仅替换变更的连接对象。撤销可以恢复原始节点绑定，同时保留阶段名称、方案及其他标注的后续修改。
  for(const old of change.base){
    const r=change.rows.find(x=>x.edge===old.edge);
    if(r&&['from','to','type','criterion','parallel'].every(k=>r[k]===old[k]))continue;
    const list=old.node?old.node.edges:path.stageLinks,i=list.indexOf(old.edge);
    if(r&&(!old.node||(r.from===old.from&&r.to===old.to)))list.splice(i,1,materialize(r,old,!!old.node));
    else{
      list.splice(i,1);
      if(r)path.stageLinks.push(materialize(r,old,false));
    }
  }
  for(const r of change.rows)if(!r.edge)path.stageLinks.push(materialize(r,null,false));
  path.stages=change.order;
  if(change.rootParallel){
    for(const s of path.stages){
      if(change.rootParallel.has(s.id))s.parallelStart=true;else delete s.parallelStart;
    }
  }
  for(const s of path.stages){
    if(change.joins?.has(s.id))s.join=change.joins.get(s.id);
    else if(forwardSources(change.rows,s.id).size<2)delete s.join;
  }
  const oldEntry=path.network?.nodes.find(n=>n.id===path.network.entry);
  if(oldEntry&&forwardSources(change.rows,oldEntry.stage).size){
    const first=path.stages.find(s=>!forwardSources(change.rows,s.id).size&&change.rows.some(r=>r.from===s.id&&r.type!=='返回复评'));
    const nodes=path.network.nodes.filter(n=>n.stage===first?.id);
    const localTargets=new Set(nodes.flatMap(n=>n.edges.filter(e=>e.type!=='返回复评').map(e=>e.to)));
    const roots=nodes.filter(n=>!localTargets.has(n.id));
    if(roots.length===1)path.network.entry=roots[0].id;
  }
}
function restoreStageLayout(path,before){
  path.stages=before.stages;path.stageLinks=before.links;
  before.stages.forEach((s,i)=>{
    if(before.joins[i]!==undefined)s.join=before.joins[i];else delete s.join;
    if(before.parallelStarts?.[i])s.parallelStart=true;else delete s.parallelStart;
  });
  if(path.network)path.network.entry=before.entry;
  for(const [node,edges] of before.nodes)node.edges=edges;
}
