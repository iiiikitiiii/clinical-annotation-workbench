const $=id=>document.getElementById(id), esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const {evidence,titles,code,templates,presetTypes}=window.workbench
const labels={project:'治疗项目',stage:'治疗阶段',branch:'条件分支',decision:'决策点',plan:'具体方案',wait:'其他处置',ref:'关联阶段'},icons={stage:'▣',branch:'◇ 若',decision:'◆',plan:'▤',wait:'◷',ref:'↗'};
function item(id,parent,type,name,refs=[]){return {id,parent,type,name,refs,status:'假设',note:'',relation:''}}

function contextOf(x){
 const a=path(x.id).slice(0,-1)
 return {condition:a.filter(y=>y.type==='branch').map(y=>y.name).join(' › '),stage:a.filter(y=>y.type==='stage').at(-1),group:groupOf(x)}
}
function factList(){
 return Object.entries(evidence).filter(([k])=>!k.startsWith('F')).map(([k,v])=>titles[k]?'<details class="fact"><summary><b class="code">'+k+'</b>'+esc(titles[k])+'</summary>'+esc(v)+'</details>':'<div class="fact"><b class="code">'+k+'</b>'+esc(v)+'</div>').join('')
}
function planReport(x){
 const rows=[['实施内容',x.content],['治疗安排',x.schedule],['启动要求',x.start],['个体调整',x.adjustment],['常规预防',x.prevention],['治疗中监测',x.monitor],['风险应对预案',x.contingency],['复评',x.review]]
 return '<details class="report"><summary>实施、预防与监测安排</summary>'+rows.filter(r=>r[1]).map(([k,v])=>'<div><b>'+k+'</b>　'+esc(v)+'</div>').join('')+'</details>'
}
function details95(x,stage,field){
 const care=['支持治疗','合并症管理','并发症及不良反应处理','营养支持','症状管理'].includes(stage?.name)||x.types?.some(t=>['营养支持','症状管理','合并症管理','并发症及不良反应处理'].includes(t))
 const section=(title,body,open)=>'<details class="extra" '+(open?'open':'')+'><summary>'+title+'</summary>'+body+'</details>'
 const impl=section(care?'干预与安排':'实施与调整',field('content',care?'干预措施':'药物组成 / 实施内容')+field('schedule','周期、疗程或安排')+(!management101(stage)&&stage?.start?'<div class="info">阶段启动条件 · '+esc(stage.start)+'</div>':'')+field('start','启动要求')+field('adjustment','个体化调整'),care)
 const safe=section('预防与监测',field('prevention','常规预防（选填）')+field('monitor','治疗中监测')+field('contingency','风险应对预案（选填）'),!care)
 return impl+safe+section('评估与后续',field('review','评估时点、内容与下一步'))
}
function care102(x){return x?.type==='plan'&&management101(contextOf(x).stage)}
function tags102(x){
 return x.refs.map(k=>'<span class="tag102" title="'+esc(evidence[k])+'">'+esc(k+' '+(titles[k]||'已移除'))+'</span>').join('')||'<small>选择临床结论</small>'
}
function intervention102(x){return [x.content,x.schedule,x.start,x.adjustment,x.prevention,x.individualTiming94??get(x.parent).timing].filter(Boolean).join('。').replace(/。+/g,'。')}
function monitoring102(x){return [x.monitor,x.contingency,x.review].filter(Boolean).join('。').replace(/。+/g,'。')}
function careReport102(p){
 const pairs=[['针对的临床问题',p.refs.map(k=>k+' '+titles[k]).join('、')],['具体干预措施',intervention102(p)],['治疗决策依据',p.opinion],['监测与后续安排',monitoring102(p)]]
 return '<div class="reading">'+pairs.filter(([k,v])=>v||k!=='监测与后续安排').map(([k,v])=>'<b>'+k+'</b><div style="white-space:pre-wrap">'+esc(v||'待填写')+'</div>').join('')+'</div>'
}
function careEditor102(x,el){
 const required='<span style="color:#b95b36">*</span>'
 const {stage,condition}=contextOf(x)
 const options=Object.keys(titles).sort().map(k=>'<label class="option102"><input type="checkbox" name="refs" value="'+k+'" '+(x.refs.includes(k)?'checked':'')+'><span><b>'+k+'</b> '+esc(titles[k])+'<small>'+esc(evidence[k])+'</small></span></label>').join('')
 const later=monitoring102(x)
 el.innerHTML='<div class="head row"><h2 class="grow">管理方案详情</h2><small id="savedPlan">自动保存</small></div>'+priority103(x)+'<div class="pad care102"><small>'+esc([stage.name,condition].filter(Boolean).join(' › '))+'</small>'+
 '<label for="careName102">方案名称 '+required+'</label><input id="careName102" name="name" required value="'+esc(x.name)+'">'+
 '<label>针对的临床问题 '+required+' <small>可多选</small></label><details class="refs102" '+(x.refs.length?'':'open')+'><summary><span id="tags102">'+tags102(x)+'</span></summary><div id="choices102">'+options+'</div></details>'+
 '<label for="careText102">具体干预措施 '+required+'</label><small>写明采取哪些措施，以及时间和实施要求。原文未明确时请注明。</small><textarea rows="4" required id="careText102" name="content" placeholder="请填写具体处理安排">'+esc(intervention102(x))+'</textarea>'+
 basis99(x)+'<details class="extra"><summary>监测与后续安排（选填） <small id="laterFlag102">'+(has92(later)?'已填写':'')+'</small></summary><textarea id="later102" rows="4" name="monitor" aria-label="监测与后续安排" placeholder="关注哪些变化？何时复评，异常时如何处理？">'+esc(later)+'</textarea></details></div>'
 el.scrollTop=0;bind99(x)
 function save(){render(true);$('savedPlan').textContent=$('save').textContent.includes('已保存')?'✓ 已保存':'已同步'}
 $('choices102').onchange=e=>{
 const box=e.target
 if(box.name!=='refs'||!titles[box.value])return
 snapshot()
 x.refs=Object.keys(titles).sort().filter(k=>k===box.value?box.checked:x.refs.includes(k))
 $('tags102').innerHTML=tags102(x);save()
 }
 for(const [id,key] of [['careName102','name'],['careText102','content'],['later102','monitor']]){
 const box=$(id)
 let editing=false
 box.onblur=()=>editing=false
 box.oninput=()=>{
 if(!editing)snapshot()
 editing=true;x[key]=box.value
 if(key==='content'){
 for(const k of ['schedule','start','adjustment','prevention'])delete x[k]
 if(get(x.parent).timing||x.individualTiming94)x.individualTiming94=''
 }
 if(key==='monitor'){delete x.review;delete x.contingency;$('laterFlag102').textContent=has92(x.monitor)?'已填写':''}
 save()
 }
 }
}

function planEditor(x,el){
 if(care102(x))return careEditor102(x,el)
 const {stage,condition,group}=contextOf(x),i=x.id,isGroup=x.type==='group'
 const strip=(key,values,type='checkbox')=>'<div class="chips">'+values.map(v=>'<label><input type="'+type+'" name="'+key+'" value="'+v+'" '+((type==='radio'?x[key]===v:x[key]?.includes(v))?'checked':'')+'><span>'+v+'</span></label>').join('')+'</div>'
 const field=(k,l)=>'<label>'+l+'</label><textarea name="'+k+'" rows="2">'+esc(x[k])+'</textarea>'
 const typeFields=isGroup?'':'<details id="typeEdit" '+(!x.types?.length?'open':'')+'><summary id="typesLabel">治疗类型 · '+esc(x.types?.join(' / ')||'未匹配，请勾选（可多选）')+'</summary>'+strip('types',kinds)+'</details>'
 const options=isGroup?'<label>治疗目标</label>'+selectBox('goal',['未填写','根治','疾病控制','其他'],x.goal):details95(x,stage,field)
 const flow=isGroup&&kids(x.parent)[0]!==x?'<label>与前项的关系</label>'+selectBox('flow',['后续开展','同步开展'],x.flow):''
 el.innerHTML='<div class="head row"><h2 class="grow">'+(isGroup?'整体计划':'方案详情')+'</h2><small id="savedPlan">自动保存</small></div>'+nodeTools(x)+'<form class="pad" id="planForm"><small>'+esc(isGroup?'设置整体计划名称和目标':[management101(stage)?'':group?.name||stage?.membership,stage?.name].filter(Boolean).join(' › '))+'</small>'+(condition?'<div class="hint">条件预案 · '+esc(condition)+'</div>':'')+'<input class="planTitle" name="name" aria-label="名称" value="'+esc(x.name)+'">'+typeFields+basis99(x)+options+flow+'</form>'
 el.scrollTop=0
 bind99(x)
 let form=$('planForm'),last
 form.onsubmit=e=>e.preventDefault()
 form.onfocusout=()=>last=null
 form.oninput=e=>{
 const input=e.target,k=input.name
 if(e.isComposing)return
 if(last!==input||['radio','checkbox'].includes(input.type))snapshot()
 last=input

 if(k==='types')x[k]=Array.from(form.querySelectorAll('input[name='+k+']:checked'),b=>b.value)
 else x[k]=input.value

 if(k==='name'&&!isGroup){
 const matched=autoTypes(x.name)
 if(matched.length||!x.manualTypes){
 x.types=matched;x.manualTypes=false
 for(let b of form.querySelectorAll('input[name=types]'))b.checked=matched.includes(b.value)
 }
 }
 if(k==='types')x.manualTypes=true
 if(k==='name'&&!isGroup)$('typeEdit').open=!x.types?.length
 if(!isGroup&&(k==='types'||k==='name'))$('typesLabel').textContent='治疗类型 · '+(x.types?.join(' / ')||'未匹配，请勾选（可多选）')

 render(true)
 $('savedPlan').textContent=$('save').textContent.includes('已保存')?'✓ 已保存':'已同步'
 }
 form.oncompositionend=e=>form.oninput(e)
}
const kinds=['化疗','免疫治疗','靶向治疗','内分泌治疗','手术','放疗','营养支持','症状管理','合并症管理','并发症及不良反应处理','其他']

function autoTypes(name){
 const index=templates.findIndex(t=>t[1]===name)
 if(index>=0)return [...presetTypes[index]]
 return [['化疗',/AC|EC|TC|紫杉|蒽环|环磷|铂|氟尿嘧啶|卡培他滨/i],['内分泌治疗',/戈舍瑞林|他莫昔芬|曲唑|西美坦|氟维司群|卵巢功能抑制/],['放疗',/放疗|照射|加量/],['手术',/切除|手术|清扫|活检/],['免疫治疗',/帕博利|免疫/],['靶向治疗',/曲妥珠|帕妥珠|靶向|替尼|西利/]].filter(([,test])=>test.test(name)).map(([type])=>type)
}
function projects(i){return kids(i).filter(x=>x.type==='project')}


function list94(id){return projects(id).flatMap(g=>plans(g.id))}
function mode94(id){
 const groups=projects(id)
 return groups.length>1?'AND':groups.length&&plans(groups[0].id).length>1?'OR':'single'
}
function select94(x){
 if(!['stage','branch'].includes(x.type))return ''
 const m=mode94(x.id)
 if(m==='single')return ''
 return '<select class="rel94" id="rel94-'+x.id+'" data-mode="'+m+'" aria-label="'+esc(x.name)+'的方案关系" title="仅设置本层直接方案的关系，条件分支独立判断" onclick="event.stopPropagation()" onchange="change94('+x.id+',this.value)"><option value="OR" '+(m==='OR'?'selected':'')+'>择一采用</option><option value="AND" '+(m==='AND'?'selected':'')+'>共同采用</option></select>'
}
function change94(id,mode){
 const before=mode94(id)
 if(before==='single'||mode===before||!['AND','OR'].includes(mode))return
 const groups=projects(id),base=groups[0],rows=list94(id)
 snapshot()
 if(mode==='AND'){
 const stars=base.preferred_ids||[]
 let next=Math.max(...data.map(n=>n.id))+1
 rows.forEach((p,k)=>{
 const g=k?item(next++,id,'project','治疗项目'):base
 if(k)data.push(g)
 g.timing=p.individualTiming94??base.timing??''
 delete p.individualTiming94
 if(stars.includes(p.id))p.savedStar94=true
 p.parent=g.id
 })
 delete base.preferred_ids
 }else{
 const starred=rows.filter(p=>p.savedStar94).map(p=>p.id)
 const equal=groups.every(g=>(g.timing||'')===(base.timing||''))
 const order=rows.map(p=>p.id)
 const slots=data.map((x,i)=>order.includes(x.id)?i:-1).filter(i=>i>=0)
 rows.forEach((p,k)=>{
 if(!equal)p.individualTiming94=get(p.parent).timing||''
 delete p.savedStar94
 p.parent=base.id
 data[slots[k]]=p
 })
 if(!equal)base.timing=''
 if(starred.length)base.preferred_ids=starred
 data=data.filter(y=>!groups.slice(1).includes(y))
 }
 render()
 $('rel94-'+id)?.focus({preventScroll:true})
 toast(mode==='AND'?'共同采用 · 所有方案均开展':'择一采用 · 点星标设置首选')
}
function timing94(p){return p.individualTiming94??get(p.parent).timing??''}
function timingForm94(id){
 const p=get(id)
 modal('方案时间安排','<div class="info">'+esc(p.name)+'</div><label>开始时间或衔接条件（选填）</label><input id="when" value="'+esc(timing94(p))+'">'+btn('保存安排','save94('+id+')','primary full'))
}
function save94(id){snapshot();get(id).individualTiming94=$('when').value.trim();$('pop').close();render()}

function canRank(x){return x?.type==='plan'&&plans(x.parent).length>1}
function toggleStar(id){
 const x=get(id)
 if(!canRank(x))return
 const p=get(x.parent),ids=new Set(p.preferred_ids||[])
 snapshot()
 if(ids.has(id))ids.delete(id);else ids.add(id)
 if(ids.size)p.preferred_ids=[...ids];else delete p.preferred_ids
 render(selected>=0)
 toast(ids.size?'本组已选 '+ids.size+' 个首选':'已取消全部首选')
 $('star'+id)?.focus({preventScroll:true})
}
function starButton(x){
 const r=preference(x)
 if(!canRank(x))return ''
 const first=r==='首选',action=first?'取消此方案的首选标记':'将此方案设为本组首选'
 return '<button type="button" id="star'+x.id+'" class="rank71 '+(first?'first':r?'alt':'neutral')+'" title="'+action+'" aria-label="'+esc(x.name)+(r?'，'+r:'')+'，'+action+'" aria-pressed="'+first+'" onclick="event.stopPropagation();toggleStar('+x.id+')">'+(r?(first?'★ ':'☆ ')+r:'☆')+'</button>'
}
function rankTag(x){
 const r=preference(x)
 if(!r)return ''
 const [style,symbol]=r==='首选'?['first','★']:['alt','☆']
 return '<em class="rank71 '+style+'">'+symbol+' '+r+'</em>'
}
function preference(x){
 if(x.type!=='plan'||plans(x.parent).length<2)return ''
 const p=get(x.parent)
 return !p.preferred_ids?.length?'':p.preferred_ids.includes(x.id)?'首选':'备选'
}
function projectCard(x,read){
 const i=x.id,rows=plans(i),multi=rows.length>1,all=projects(x.parent),many=all.length>1
 let caption=many?'项目 '+(all.indexOf(x)+1):'治疗安排'
 let timing=read?(rows.some(v=>v.individualTiming94!==undefined)?'':esc(x.timing||'时间未明确')):btn(esc(x.timing||'时间安排')+' ▾','timingDialog('+i+')','link timing')
 let hd='<div class="row projectHead"><small class="grow">'+(many?caption+' · ':'')+(multi?'以下方案选一项':'')+'</small>'+timing+'</div>'
 if(rows.length&&care102(rows[0]))hd=multi?'<small>以下方案选一项</small>':''
 let cards=rows.map(p=>{
 const pref=preference(p)
 const rank=read?rankTag(p):starButton(p)
 if(care102(p))return '<div class="node row plan">'+rank+'<div class="grow"><span class="kind">方案</span> <b>'+badge103(p)+direct103(p)+esc(p.name)+'</b></div></div>'+careReport102(p)
 const mode=p.individualTiming94?esc(p.individualTiming94):''
 return '<div class="node row plan '+(!read&&selected===p.id?'sel':'')+'" '+(read?'':'id="n'+p.id+'" tabindex="0" onclick="pick('+p.id+')" onkeydown="if(event.target===this&&event.key===\'Enter\')pick('+p.id+')"')+'>'+rank+'<div class="grow"><span class="kind">方案</span> <b>'+badge103(p)+direct103(p)+esc(p.name||'未命名方案')+'</b><div class="typeTags">'+(p.types||[]).map(t=>'<span>'+esc(t)+'</span>').join('')+(!p.types?.length?'<small>待选类型</small>':'')+(mode?'<small class="green">'+mode+'</small>':'')+'</div></div></div>'+(read?report99(p)+planReport(p):'')
 }).join('')
 return '<div class="project" '+(read?'':'id="n'+i+'"')+'>'+hd+cards+(read?'':btn('＋ 添加可选方案','choose('+i+')'))+'</div>'
}
function timingDialog(id){
 const p=get(id)
 modal('时间安排','<div class="info">'+esc(plans(id).map(x=>x.name).join(' 或 '))+'</div><label>项目开始时间或衔接条件（选填）</label><input id="when" placeholder="例如：术后恢复后开始" value="'+esc(p.timing)+'"><div class="row actions">'+['同步开展','前项完成后开始','时间未明确'].map(s=>btn(s,"$('when').value=this.textContent",'')).join('')+'</div>'+btn('保存安排','saveTiming('+id+')','primary full'))
}
function saveTiming(id){snapshot();get(id).timing=$('when').value.trim();$('pop').close();render(true)}
function addPlan(parent,name){if(get(parent)?.continue_path)return toast('请先取消直接继续');if(follow96(get(parent)))return toast('观察随访直接填写详情，无需添加方案');
 const base=get(parent)?.type==='project'?get(parent).parent:parent
 const groups=projects(base),isAlt=groups.length===1
 parent=isAlt?groups[0].id:base
 if(!name.trim())return
 if(list94(base).some(x=>x.name===name)){toast('该方案已添加');$('pop').close();return}
 snapshot();fold.clear()
 let id=Math.max(0,...data.map(x=>x.id))+1
 if(!isAlt){data.push(item(id,base,'project','治疗项目'));parent=id++}
 const project=get(parent),prior=plans(parent)


 const x=item(id,parent,'plan',name);if(!path(parent).some(management101))x.types=autoTypes(name)
 data.push(x);selected=id;$('pop').close();render();$('n'+id).scrollIntoView({block:'nearest'})
 if(isAlt)toast('择一采用 · 可在下拉框切换关系');else if(groups.length>1)toast('已加入共同采用的方案')
}
function empty93(){
 return '<div class="empty93"><h2>开始标注治疗路径</h2><p>已明确治疗方向，或需要根据条件选择不同阶段？</p><div>'+btn('＋ 添加治疗','treatment(0)','primary')+btn('＋ 按条件选治疗阶段',"add(0,'decision')",'')+'</div></div>'
}
function planHere93(id,name){if(follow96(get(id)))return toast('观察随访直接填写详情，无需添加方案');
 const x=get(id),addTo=t=>name?addPlan(t,name):choose(t)
 if(x.type==='plan')id=get(x.parent).parent
 const host=get(id)
 if(host.continue_path)return toast('请先点击「更改」取消直接继续')
 if(host.type!=='stage'&&!(host.type==='branch'&&inside(id)))return toast('请先选择治疗阶段或阶段内的条件分支')
 const groups=projects(id)
 return addTo(groups.length===1?groups[0].id:id)
}
function use(i){
 const x=get(selected)
 if(!x)return toast('请先选中阶段、阶段内分支或方案名称')
 planHere93(x.id,templates[i][1])
}
function isStep93(x){return ['group','stage','decision'].includes(x.type)&&!inside(x.parent)}
function scope93(parent){
 const p=get(parent)
 return !p?'整条路径':(p.type==='group'?'计划内 · ':'分支内 · ')+p.name
}
function gap93(x){
 if(!isStep93(x))return ''
 const last=kids(x.parent).at(-1)===x
 const scope=scope93(x.parent)
 const label=last?(!x.parent?'路径末尾':get(x.parent).type==='group'?'计划内':'分支内'):'插入'
 const title=esc(scope+' · 在「'+x.name+'」后添加')
 return '<div class="gap93 '+(last?'end93':'mid93')+' '+(!x.parent?'root93':'')+'"><button type="button" class="dot93" aria-expanded="false" aria-label="'+title+'" title="'+title+'" onclick="gapMenu93(event,this,'+x.id+')"><b>＋</b><span>'+label+'</span></button></div>'
}
function gapChoices93(x){
 const pos={after:x.id,flow:'后续开展'}
 return [['↓ 添加下一阶段',()=>treatment(x.parent,pos)],['∥ 添加同步治疗',()=>treatment(x.parent,{...pos,flow:'同步开展'})],['◇ 按条件选治疗阶段',()=>add(x.parent,'decision','',0,pos)]]
}
function gapMenu93(e,trigger,i){
 e.stopPropagation()
 if(trigger===anchorBtn){dismissMenu(true);return}
 dismissMenu()
 const x=get(i)
 showMenu93(trigger,scope93(x.parent)+' · 在「'+x.name+'」后',gapChoices93(x))
}
function insertAfter(id,pos){
 if(!pos)return
 const a=get(pos.after),b=get(id)
 if(!a||!b||a.parent!==b.parent)return
 b.flow=pos.flow
 data.splice(data.indexOf(b),1);data.splice(data.indexOf(a)+1,0,b)
}
function priority103(x){
 if(!['plan','wait','decision'].includes(x.type))return ''
 return '<label class="priority103" title="仅在延误可能造成严重后果、需要紧急评估或处理时勾选"><input type="checkbox" '+(x.p0?'checked':'')+' onchange="flag103('+x.id+',this.checked)"><strong>P0</strong> 紧急优先处理</label>'
}
function flag103(id,on){
 const x=get(id)
 if(!x||!['decision','wait','plan'].includes(x.type))return
 snapshot();if(on)x.p0=true;else delete x.p0
 render(true)
}
function badge103(x){
 return x.p0?'<strong class="p0103" title="紧急优先处理">P0</strong> ':''
}
function pass103(id,on){
 const b=get(id)
 if(b.type!=='branch'||kids(id).length)return
 snapshot();selected=id
 if(on)b.continue_path=true;else delete b.continue_path
 render()
}
function skip103(x,live){
 if(!x.continue_path)return ''
 return '<div class="skip103">↳ 无需额外处理，继续后续路径'+(live?btn('更改','pass103('+x.id+',false)'):'')+'</div>'
}
function mixed103(id){return kids(id).some(x=>x.type==='decision')&&projects(id).length>0}
function direct103(x){
 return x.type==='plan'&&inside(x.parent)&&mixed103(get(x.parent).parent)?'<small class="direct103" title="不受同级决策点的分支限制">直接开展</small> ':''
}
function local103(x){
 if(follow96(x)||x.continue_path||!kids(x.id).length)return ''
 const stage=x.type==='stage',branch=x.type==='branch'&&inside(x.id)
 if(!stage&&!branch)return ''
 const label=stage?'阶段内':'分支内'
 return '<div class="gap93 end93 local103"><button type="button" class="dot93" title="在「'+esc(x.name)+'」内添加" aria-expanded="false" onclick="localMenu103(event,this,'+x.id+')"><b>＋</b><span>'+label+'</span></button></div>'
}
function localMenu103(e,trigger,id){
 e.stopPropagation()
 if(trigger===anchorBtn){dismissMenu(true);return}
 dismissMenu()
 const x=get(id)
 showMenu93(trigger,(x.type==='stage'?'阶段内 · ':'分支内 · ')+x.name,insertionOptions(x))
}
function insertionOptions(x){
 if(follow96(x)||x.continue_path)return []
 const i=x.id,c=kids(i),choices=[]
 const opt=(label,fn)=>choices.push([label,fn])
 const decision=()=>add(i,'decision')
 if(x.type==='group'&&!c.length){
 opt('添加治疗阶段',()=>treatment(i))
 opt('按条件选治疗阶段',decision)
 }
 if(x.type==='decision')opt('添加条件分支',()=>add(i,'branch'))
 if(x.type==='stage'||x.type==='branch'&&inside(i)){
 opt(c.length?'添加方案':'直接添加方案',()=>planHere93(i))
 opt('按条件选方案',decision)
 }
 if(x.type==='branch'){
 if(!inside(i)&&!c.some(isStep93))opt('添加治疗阶段',()=>treatment(i))
 if(inside(i)||!c.length)opt('其他处置',()=>add(i,'wait'))
 if(!c.length)opt('无需额外处理',()=>pass103(i,true))
 }
 return choices
}

function short93(label){
 return ({'添加方案':'方案','添加治疗阶段':'阶段','添加条件分支':'分支','直接添加方案':'直接添加方案'})[label]||label
}
function main93(x){
 if(x.continue_path)return ''
 return insertionOptions(x).slice(0,count7(x)).map(([label],j)=>'<button type="button" title="'+(label==='其他处置'?when100:label)+'" onclick="add7('+x.id+','+j+')">＋'+short93(label)+'</button>').join('')
}
function stageButton95([n,j]){return '<button type="button" id="stage93'+j+'">'+n+'</button>'}
function treatment(p,pos=null){
 const options=['新辅助治疗','手术治疗','术后辅助治疗','晚期一线治疗','晚期二线治疗','维持治疗','支持治疗','合并症管理','观察随访','并发症及不良反应处理','辅助放疗','辅助内分泌治疗','辅助靶向治疗']
 const grouped=p&&path(p).some(x=>x.type==='group')
 const a=pos?get(pos.after):null
 const heading=!a?'添加治疗':pos.flow==='同步开展'?'添加同步治疗':'添加下一阶段'
 const where=esc(scope93(p)+(a?' · '+(pos.flow==='同步开展'?'与「'+a.name+'」同步':'接在「'+a.name+'」之后'):''))
 const overall=grouped?'':'<div class="sub97">整体治疗计划</div><div class="choices"><button class="option" id="peri93">围术期治疗<small>新辅助 → 手术 → 术后辅助</small></button><button class="option" id="convert93">转化治疗<small>系统治疗 → 可切除性复评</small></button></div>'
 const buttons=ids=>'<div class="row actions">'+ids.map(j=>stageButton95([options[j],j])).join('')+'</div>'
 modal(heading,'<div class="info">'+where+'</div><div class="menu97">'+
 '<section><h3>抗肿瘤治疗</h3>'+overall+'<div class="sub97">单个治疗阶段</div>'+buttons([0,1,2,10,11,12,3,4,5])+'</section>'+
 '<section><h3>支持与管理</h3>'+buttons([6,7,9])+'<small>已有问题需独立干预时单列。常规预防与监测填在具体方案中。</small></section>'+
 '<section class="follow97"><button type="button" id="stage938">观察随访</button><small>直接填写随访计划，无需添加方案</small></section>'+
 '<form id="customStage" class="row"><input required placeholder="自定义阶段名称" maxlength="80"><button class="primary" style="flex:none">添加</button></form></div>')
 if(!grouped){$('peri93').onclick=()=>bundle(p,0,pos);$('convert93').onclick=()=>bundle(p,1,pos)}
 options.forEach((name,j)=>$('stage93'+j).onclick=()=>add(p,'stage',name,0,pos))
 $('customStage').onsubmit=e=>{e.preventDefault();const n=e.target.elements[0].value.trim();if(n)add(p,'stage',n,0,pos)}
}

function removeNode(id){
 const x=get(id),p=get(x.parent)
 let ids=data.filter(y=>path(y.id).some(z=>z.id===id)).map(y=>y.id)
 snapshot();selected=x.parent
 if(p?.type==='project'){
 const remain=plans(p.id).filter(y=>y.id!==id)
 if(!remain.length){ids.push(p.id);selected=p.parent}
 else{selected=remain[0].id;const keep=(p.preferred_ids||[]).filter(v=>v!==id);if(remain.length>1&&keep.length)p.preferred_ids=keep;else delete p.preferred_ids}
 }
 data=data.filter(y=>!ids.includes(y.id)&&!ids.includes(y.target));if(p?.type==='project'){
 const left=list94(p.parent)


 if(left.length===1){
 const last=left[0]
 delete last.savedStar94
 if(last.individualTiming94!==undefined){get(last.parent).timing=last.individualTiming94;delete last.individualTiming94}
 }
 }render();toast('已移除，可撤销')
}
function sample(){return structuredClone(window.workbench.seed)}
function follow96(x){return x?.type==='stage'&&x.kind==='followup'}
function has92(text){return !!text?.trim()}
function outcome99(x){return x?.type==='plan'||follow96(x)||x?.type==='wait'}
function owners9(i=0){return kids(i).flatMap(x=>outcome99(x)?[x]:owners9(x.id))}
function heading99(x){return path(x.id).filter(y=>!['project','decision'].includes(y.type)).map(title).join(' › ')}
function covered92(x){return outcome99(x)&&has92(x.opinion)}
function coverage92(){
 const a=owners9(),miss=a.filter(x=>!covered92(x))
 return {total:a.length,covered:a.length-miss.length,missing_plan_ids:miss.filter(x=>x.type==='plan').map(x=>x.id),missing_outcome_ids:miss.map(x=>x.id)}
}
function status92(){return !issues().length&&owners9().length&&completed92===JSON.stringify(data)?'complete':'draft'}
function summary9(){
 const c=coverage92(),el=$('count9'),need=c.total-c.covered
 el.textContent='治疗决策依据　'+c.covered+'/'+c.total
 el.className=need?'miss92':''
 el.title=need?'定位第一项待填依据':'查看填写检查'
 const complete=status92()==='complete'
 $('finish92').textContent=complete?'✓ 已完成':'完成标注'
 $('finish92').disabled=complete
}
function locate92(){
 const id=coverage92().missing_outcome_ids[0]
 if(id)open9(id);else review92()
}
function open9(id){
 if(!outcome99(get(id)))return
 jump(id)
 $('body9').focus({preventScroll:true})
 $('body9').scrollIntoView({block:'nearest'})
}
function mark99(x){
 return !outcome99(x)?'':covered92(x)?'<em class="ok99" title="决策依据已填写" aria-label="决策依据已填写">✓</em>':'<em class="missing99">待填依据</em>'
}
function sources99(x){
 if(x.type!=='plan')return []
 const st=contextOf(x).stage
 if(!st)return []
 return owners9(st.id).filter(y=>y.type==='plan'&&y!==x&&contextOf(y).stage===st&&has92(y.opinion)).sort((a,b)=>Number(a.parent!==x.parent)-Number(b.parent!==x.parent))
}
function basis99(x){
 if(!outcome99(x))return ''
 const hint=(care102(x)?'结合患者当前的问题，说明为什么需要这项干预，以及选择它的理由。':follow96(x)?'为什么现在转入随访？结合本例说明要关注什么，以及这样安排的依据。':x.type==='wait'?'结合患者的病情或检查结果，说明为什么现在要这样处理。还缺什么信息，或哪些风险会影响下一步治疗？':'结合患者的病情和检查结果，说明为什么选这个方案。若是备选，写清什么情况下才考虑。')+' 末尾注明依据资料、推荐级别和证据等级，例如（指南名称及年份，表号，Ⅰ级推荐，证据等级1A）。资料未注明等级时请如实说明。'
 return '<div class="basis99"><div class="row"><label class="grow" for="body9">治疗决策依据 <span style="color:#b95b36">*</span></label>'+(sources99(x).length?btn('复制其他方案依据 ▾','copyMenu99('+x.id+')'):'')+'</div><small id="hint99">'+hint+'</small><textarea id="body9" aria-required="true" aria-describedby="hint99" rows="5" placeholder="请结合本例填写">'+esc(x.opinion)+'</textarea></div>'
}
function bind99(x){
 if(!outcome99(x))return
 const box=$('body9')
 let typing=false
 box.onblur=()=>typing=false
 box.oninput=e=>{
 e?.stopPropagation?.()
 if(!typing)snapshot()
 typing=true;x.opinion=box.value
 render(true)
 }
 box.oncompositionend=e=>box.oninput(e)
}
function copyMenu99(id){
 const x=get(id),choices=sources99(x)
 modal('复制同阶段方案依据','<small>只复制文字。请核对分支条件、方案差异和出处。</small>'+choices.map(p=>'<button type="button" class="source99" onclick="copy99('+id+','+p.id+')">'+(contextOf(p).condition?'<small>'+esc(contextOf(p).condition)+'</small>':'')+'<b>'+esc(p.name)+'</b><span>'+esc(p.opinion)+'</span></button>').join(''))
}
function closeCopy99(){$('pop').close()}
function copy99(id,source,confirmed=false){
 const x=get(id),p=get(source)
 if(selected!==id||!sources99(x).includes(p))return
 if(!confirmed&&has92(x.opinion))return modal('替换当前依据？','<p>当前正文已有内容。确认后将用「'+esc(p.name)+'」的依据替换，可撤销。</p>'+btn('保留原文','closeCopy99()')+btn('确认替换','copy99('+id+','+source+',true)','primary'))
 snapshot();x.opinion=p.opinion;$('pop').close();render();$('body9').focus({preventScroll:true});toast('已复制，请按当前方案修改')
}
function review92(blocked=false){
 const c=coverage92(),other=issues().filter(([i])=>i>0)
 const missing=c.missing_outcome_ids.map(id=>btn(esc(heading99(get(id)))+' ↗','open9('+id+')','full')).join('')
 const extra=other.map(([i,m])=>btn(esc(get(i).name)+' · '+m+' ↗','jump('+i+')','full')).join('')
 modal(blocked?'尚不能完成标注':'标注检查','<b>治疗决策依据已填写 '+c.covered+' / '+c.total+' 项</b>'+(!c.total?'<p>请添加具体方案、观察随访或其他处置。</p>':'')+(missing?'<p>待填写</p>'+missing:'')+(extra?'<h3>路径待补充项</h3>'+extra:'')+(!missing&&!extra&&c.total?'<p class="green">✓ 路径和依据填写检查通过</p>':'')+'<p class="muted">仅检查是否填写，不判断医学内容是否充分。</p>')
}
function report99(x){return outcome99(x)?'<div class="reading"><b>治疗决策依据</b><div style="white-space:pre-wrap">'+esc(has92(x.opinion)?x.opinion:'待填写')+'</div></div>':''}

function finish92(){
 if(!coverage92().total||issues().length){review92(true);return}
 completed92=JSON.stringify(data);render(true)
 toast($('save').textContent.includes('已保存')?'标注已在本地完成，修改后自动转为草稿':'已完成，请导出保存')
}

function refs9(x){if(care102(x))return [...x.refs];return [...new Set(path(x.id).flatMap(y=>y.refs||[]))]}
function actions(x){
 let i=x.id
 if(x.type==='group')return main93(x)
 if(x.type==='decision')return plus(i,'branch','分支')
 if(x.type==='stage')return main93(x)
 if(x.type==='branch')return main93(x)
 return ''
}
function groupOf(x){return path(x.id).slice(0,-1).reverse().find(y=>y.type==='group')}
function belongs(x){if(management101(x))return '';return groupOf(x)?.name||x.other||x.membership||''}
function tree(id,read=false){
 const container=get(id),canAdd=container&&(container.type==='stage'||container.type==='branch'&&inside(id)),n=projects(id).length
 const more=!read&&canAdd?btn(n?'＋ 添加其他治疗':'＋ 添加方案','choose('+id+')','dash more'):''
 return (n>1?'<div class="together">以下 '+n+' 项共同采用</div>':'')+kids(id).map((x,k)=>{
 if(x.type==='project')return projectCard(x,read)
 let i=x.id,t=x.type,stage=t==='stage',group=t==='group',tag=stage&&!groupOf(x)?belongs(x):'',ref=x.refs.join(' · '),multi=false
 let flow=k&&['group','stage','decision'].includes(t)&&!inside(id)?(x.flow==='同步开展'?'∥ 同步开展':'↓ 后续'):''
 let past=(management101(x)?[]:x.past||[]).map(r=>'<span>✓ '+esc(evidence[r])+'</span>').join('')
 let status=t==='branch'?x.status:group?x.goal:tag
 let line=(flow?'<div class="flow">'+flow+'</div>':'')+'<div class="node row '+t+(!read&&selected===i?' sel':'')+'" '+(read?'':'id="n'+i+'" tabindex="0" onkeydown="if(event.target===this&&event.key===\'Enter\')pick('+i+')" onclick="pick('+i+')"')+'><span class="kind">'+nodeLabel(x)+'</span><span class="grow">'+badge103(x)+esc(title(x)||"未命名方案")+'</span>'+(status?'<span class="pill">'+esc(status)+'</span>':'')+(multi?'<small>'+esc(x.relation||'关系待选')+'</small>':'')+(read?'':actions(x))+(ref?'<small class="basis">'+ref+'</small>':'')+'</div>'

 if(read)line+=report99(x)
 if(x.continue_path)return line+skip103(x,false)
 if(follow96(x))return line+'<div class="reading">'+[['随访安排',x.schedule],['随访内容',x.content],['异常及后续',x.next]].filter(r=>r[1]).map(([k,v])=>'<div><b>'+k+'</b>　'+esc(v)+'</div>').join('')+'</div>'
 if(past)line+='<div class="past"><small>既往已完成 · 仅引用</small>'+past+'</div>'
 if(!management101(x)&&x.start)line+='<div class="note">启动条件　'+esc(x.start)+'</div>'
 if(!management101(x)&&x.note)line+='<div class="note">'+esc(x.note)+'</div>'
 let children=(kids(i).length||stage||t==='branch'&&inside(i))?'<div class="nest">'+tree(i,read)+'</div>':read&&['stage','decision','branch','group'].includes(t)?'<small>待补充</small>':''
 if(group)return '<div class="bundle">'+line+(read?'':btn(fold.has(i)?'展开计划 ⌄':'收起计划 ⌃','toggleGroup('+i+')'))+(read||!fold.has(i)?children:'')+'</div>'
 return line+children
 }).join('')+more
}
function toggleGroup(i){fold.has(i)?fold.delete(i):fold.add(i);render()}
function bundle(p,conversion,pos=null){
 snapshot();let i=Math.max(0,...data.map(x=>x.id))+1,n=conversion?'转化治疗':'围术期治疗'
 data.push({...item(i,p,'group',n),kind:n})
 let j=i
 for(let s of conversion?['系统治疗']:['新辅助治疗','手术治疗','术后辅助治疗'])data.push(item(++j,i,'stage',s))
 if(conversion)data.push(item(++j,i,'decision','复评后能否切除？'))
 insertAfter(i,pos);selected=i;fold.clear();$('pop').close();render();$('n'+i).scrollIntoView({block:'nearest'})
}
function short96(x){
 const s=(x.schedule||'').trim()
 return s.length>18?s.slice(0,17)+'…':s
}
function edit96(x){
 const el=$('editor'),g=groupOf(x)
 const field=(k,title,hint)=>'<label for="f96'+k+'">'+title+'</label><textarea id="f96'+k+'" rows="3" placeholder="'+hint+'">'+esc(x[k])+'</textarea>'
 const flow=kids(x.parent)[0]===x?'':'<label>与前项的关系</label>'+selectBox('flow',['后续开展','同步开展'],x.flow).replace('<select ','<select id="flow96" ')

 const context=path(x.id).slice(0,-1).map(title).join(' › ')
 el.innerHTML='<div class="head row"><h2 class="grow">观察随访</h2><small id="saved96">自动保存</small></div><div class="pad">'+(context?'<small>'+esc(context)+'</small>':'')+flow+basis99(x)+field('schedule','随访安排','起始时间、频率或持续时间，按原文填写')+field('content','随访内容','复查项目、观察指标或评估内容')+'<details class="extra" '+(x.next?'open':'')+'><summary>异常情况及后续安排（选填）</summary>'+field('next','后续安排','记录原文明确的异常处理安排')+'</details>'+'</div>'
 el.scrollTop=0
 bind99(x)
 for(const [k,id] of Object.entries({schedule:'f96schedule',content:'f96content',next:'f96next',...(flow?{flow:'flow96'}:{})})){
 const input=$(id)
 let editing=false
 input.onblur=()=>editing=false
 input.oninput=e=>{
 if(e?.isComposing)return
 if(!editing||k==='flow')snapshot()
 editing=true;x[k]=input.value;render(true)
 $('saved96').textContent=$('save').textContent.includes('已保存')?'✓ 已保存':'已同步'
 }
 input.oncompositionend=()=>input.oninput()
 }
}


const when100='医生明确要求暂缓、停止、不做某项治疗，或先检查、复评、会诊时使用。已有方案或随访能完整表达时，无需重复添加。'
function fields100(x,create=false){
 const context=path(x.parent).filter(n=>n.type==='branch').map(title).join(' › ')
 return (context?'<small>当前条件 · '+esc(context)+'</small>':'')+'<div class="when100">'+when100+'</div><label for="action100">处置内容 <span style="color:#b95b36">*</span></label><small class="how100" id="how100">写清要做什么或暂不做什么。若医生给出了复评条件或下一步安排，也请写上。</small><textarea required rows="3" id="action100" aria-describedby="how100" placeholder="例如，暂缓辅助化疗，待手术切口恢复后再评估。">'+esc(x.name)+'</textarea>'+basis99(x).replaceAll('body9',create?'draft100':'body9').replaceAll('hint99',create?'draftHint100':'hint99')
}
function new100(parent,pos){
 modal('添加其他处置','<form id="other100">'+fields100({type:'wait',parent,name:''},true).replaceAll('action100','newAction100').replaceAll('how100','newHow100')+'<button class="primary full" type="submit">添加处置</button></form>')
 $('newAction100').focus()
 $('other100').onsubmit=e=>{
 e.preventDefault()
 const n=$('newAction100').value.trim(),basis=$('draft100').value.trim()
 if(!n){$('newAction100').focus();return}
 add(parent,'wait',n,0,pos,basis)
 if(!basis)$('body9').focus({preventScroll:true})
 }
}
function edit100(x){
 const el=$('editor')
 el.innerHTML='<div class="head row"><h2 class="grow">其他处置</h2><small>自动保存</small></div>'+priority103(x)+'<div class="pad">'+fields100(x)+'</div>'
 el.scrollTop=0;bind99(x)
 const input=$('action100')
 let typing=false
 input.onblur=()=>typing=false
 input.oninput=()=>{if(!typing)snapshot();typing=true;x.name=input.value;render(true)}
}
function management101(x){
 return x?.type==='stage'&&!follow96(x)&&(x.management101||['支持治疗','合并症管理','并发症及不良反应处理'].includes(x.name.trim()))
}
function edit(){
 if(get(selected)?.type==='wait')return edit100(get(selected))

 if(follow96(get(selected)))return edit96(get(selected))

 let x=get(selected),el=$('editor');if(x?.type==='project')x=plans(x.id)[0];if(['plan','group'].includes(x?.type))return planEditor(x,el);el.scrollTop=0
 el.innerHTML='<div class="head row"><h2 class="grow">标注详情</h2><small>'+(x?labels[x.type]:'')+'</small></div>'
 if(!x){el.innerHTML+='<div class="pad">先在中间选择治疗方式。点击节点名称，在这里编辑详情。</div>';return}
 let t=x.type,i=x.id,g=groupOf(x),stage=t==='stage',siblings=kids(x.parent)
 let field=(label,html)=>'<label>'+label+'</label>'+html,input=(k,v)=>'<input maxlength="150" name="'+k+'" value="'+esc(v)+'">'
 let checks=(key,isPast)=>Object.entries(evidence).filter(([r])=>r.startsWith('F')===isPast).map(([r,n])=>'<label class="check"><input type="checkbox" name="'+key+'" value="'+r+'" '+(x[key]?.includes(r)?'checked':'')+'> '+r+' '+esc(n)+'</label>').join('')
 let html=t==='ref'?btn('查看原阶段 ↗','jump('+x.target+')'):field(t==='group'?'计划名称':labels[t],input('name',x.name))
 if(t==='group')html+=field('治疗目标',selectBox('goal',['未填写','根治','疾病控制','其他'],x.goal))
 if(['group','stage','decision'].includes(t)&&!inside(x.parent)&&siblings[0]!==x)html+=field('与前项的关系',selectBox('flow',['后续开展','同步开展'],x.flow))
 if(stage&&!management101(x)){
 html+='<details><summary id="refsSummary">关联依据 · '+(x.refs.join('、')||'选择')+'</summary>'+checks('refs',false)+'</details>'
 let attr=field('所属整体计划',selectBox('membership',['未标注','无关联整体计划','围术期治疗','转化治疗','其他整体计划','尚不明确'],x.membership))+field('其他计划名称（选填）',input('other',x.other))
 html+=g?field('所属整体计划','<div class="info">'+esc(g.name)+' · 自动继承</div>'):x.name.includes('术后辅助')||x.membership?attr:'<details><summary>关联整体计划</summary>'+attr+'</details>'
 if(checks('past',true))html+=field('关联既往治疗（不重复建阶段）',checks('past',true))
 html+=field('启动条件（选填）',input('start',x.start))
 }
 if(t==='branch'&&!kids(i).length)html+=x.continue_path?skip103(x,true):btn('无需额外处理，继续后续路径','pass103('+i+',true)','link')
 if(t==='branch')html+=field('本例状态',selectBox('status',['假设','已满足','不满足','待明确'],x.status))
 if(['plan','stage','group','decision'].includes(t)&&!stage)html+='<details><summary id="refsSummary">关联依据 · '+(x.refs.join('、')||'选择')+'</summary>'+checks('refs',false)+'</details>'
 if(!management101(x))html+=field('补充说明（选填）','<textarea rows="2" name="note">'+esc(x.note)+'</textarea>')
 el.innerHTML+=nodeTools(x)+'<div class="pad"><form id="editform">'+html+'</form></div>'
 let f=$('editform'),m=f.elements.membership
 const managed=management101(x)
 if(stage&&f.elements.name)f.elements.name.onchange=()=>{if(!managed&&management101(x))edit()}
 if(m){let show=()=>{let o=f.elements.other;o.hidden=o.previousElementSibling.hidden=m.value!=='其他整体计划'};m.onchange=show;show()}
 let last
 f.onsubmit=e=>e.preventDefault()
 f.onfocusout=()=>last=null
 f.oninput=e=>{
 if(e.isComposing)return
 if(last!==e.target||e.target.type==='checkbox'||e.target.tagName==='SELECT')snapshot()
 last=e.target
 applyFields(f,x,stage)
 }
 f.oncompositionend=e=>f.oninput(e)
}
function result(){
 return {case_id:code,status:status92(),coverage:coverage92(),recommendations:owners9().map(x=>({id:x.id,node_type:x.type,section_title:heading99(x),outcome_id:x.id,plan_ids:x.type==='plan'?[x.id]:[],recommendation_text:x.opinion||'',refs:refs9(x)})),nodes:data.map(x=>{let y={...x};delete y.priority;delete y.relation;delete y.opinion;delete y.savedStar94;delete y.individualTiming94;if(outcome99(x)){y.decision_basis=x.opinion||'';y.covered=covered92(x);y.recommendation_id=x.id;y.condition=contextOf(x).condition;y.stage_id=follow96(x)?x.id:contextOf(x).stage?.id}if(care102(x)){
 y.clinical_problem_refs=[...x.refs];y.intervention=intervention102(x);y.monitoring_and_followup=monitoring102(x)
 for(const k of ['types','manualTypes','content','monitor','schedule','adjustment','review','start','prevention','contingency','note','refs'])delete y[k]
 }else if(x.type==='plan')y.plan_timing=timing94(x);if(['stage','branch'].includes(x.type)&&mode94(x.id)!=='single')y.plan_relation=mode94(x.id)
 if(x.type==='project'){y.relation=plans(x.id).length>1?'OR':'single';y.plan_ids=plans(x.id).map(p=>p.id)}
 if(projects(x.id).length){y.project_ids=projects(x.id).map(p=>p.id);if(y.project_ids.length>1)y.project_relation='AND'}
 if(x.type==='decision')y.relation='IF'
 if(x.continue_path)y.branch_result='continue'
 if(['stage','branch'].includes(x.type)&&inside(x.id)&&kids(x.id).some(n=>n.type==='decision')){
 y.independent_decision_ids=kids(x.id).filter(n=>n.type==='decision').map(n=>n.id)
 y.direct_plan_ids=list94(x.id).map(n=>n.id)
 }
 if(x.type==='plan'&&preference(x))y.priority=preference(x)

 if(y.type!=='branch')delete y.status
 if(y.type==='stage'){
 y.group_id=groupOf(x)?.id||null
 if(management101(x)){for(const key of ['membership','other','past','start','note','management101','refs'])delete y[key]}
 else y.overall_plan=x.other||belongs(x)||null
 }
 if(['group','stage','decision'].includes(x.type)&&!inside(x.parent)){y.flow=kids(x.parent)[0]===x?'起点':x.flow||'后续开展';if(y.flow==='后续开展')y.relation='THEN'}
 return y}),issues:issues()}
}

const fold=new Set();labels.group="整体治疗计划";icons.group="▤";
let {completed92='',data=sample(),selected=data[0]?.id||0}=window.workbench.draft||{},stack=[],filterText='',category='全部',timer
const get=id=>data.find(x=>x.id===id),kids=id=>data.filter(x=>x.parent===id),path=id=>id?[...path(get(id).parent),get(id)]:[],inside=id=>path(id).some(x=>x.type==='stage'),plans=id=>kids(id).filter(x=>x.type==='plan'),title=x=>x.type==='ref'?get(x.target)?.name:x.name;
function toast(t){$('msg').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('msg').textContent='',2400)}
function snapshot(){stack.push(JSON.stringify({data,selected}));if(stack.length>80)stack.shift()}
function undo(){fold.clear();if(stack.length){({data,selected}=JSON.parse(stack.pop()));render()}}
function modal(t,html){$('pop').classList.remove('pathModal');$('pop').innerHTML='<div class="row"><h2 class="grow">'+t+'</h2><button class="link" onclick="$(\'pop\').close()">✕</button></div><div class="line"></div>'+html;if(!$('pop').open)$('pop').showModal()}
function resetPath(example){closed7.clear();fold.clear();snapshot();data=example?sample():[];selected=example?(data.find(x=>x.p0)||owners9()[0])?.id||0:0;render();toast('已切换，可撤销')}
function btn(text,action,cls='link'){return '<button type="button" class="'+cls+'" onclick="event.stopPropagation();'+action+'">'+text+'</button>'}
function plus(id,t,text){return btn('＋ '+text,'add('+id+',\''+t+'\')','dash')}
function pick(id){selected=id;render();if(innerWidth<=760)$('editor').scrollIntoView({behavior:'smooth'})}
function jump(id){reveal7(Math.abs(id));if($('pop').open)$('pop').close();if(id<0)open9(-id);else pick(id);if(innerWidth>760)$('n'+Math.abs(id))?.scrollIntoView({block:'center'})}
function add(parent,type,name='',target=0,pos=null,basis=''){if(get(parent)?.continue_path)return toast('请先点击「更改」取消直接继续');fold.clear();if(type==='wait'&&!name)return new100(parent,pos);if(type==='stage'&&!name)return treatment(parent,pos);if(type==='plan')return name?addPlan(parent,name):choose(parent)
if(!name&&type!=='ref'){let options=type==='stage'?['手术治疗','术前新辅助治疗','术后辅助治疗','进一步评估','随访观察']:type==='decision'?Object.entries(evidence).filter(([k])=>k.startsWith('M')).map(([,v])=>v):['满足条件','不满足条件','尚未明确'];
modal(type==='decision'?(inside(parent)?'按条件选方案':'按条件选治疗阶段'):'添加'+labels[type],(pos?'<div class="info">'+esc(scope93(parent)+' · 接在「'+get(pos.after).name+'」之后')+'</div>':'')+'<form id="newform"><label>'+(type==='decision'?'需要判断什么？':type==='branch'?'在什么条件下？':labels[type])+'</label><input id="newname" required maxlength="120" autocomplete="off" placeholder="输入内容或选择下方示例"><div class="row actions">'+options.map(v=>btn(esc(v),"$(\'newname\').value=this.textContent",'')).join('')+'</div><button class="primary full">添加</button></form>');$('newname').focus();$('newform').onsubmit=e=>{e.preventDefault();let v=$('newname').value.trim();if(v)add(parent,type,v,0,pos)};return}
snapshot();let id=Math.max(0,...data.map(x=>x.id))+1,x=item(id,parent,type,name);if(type==='stage'&&['观察随访','随访观察'].includes(name)){x.kind='followup';x.name='观察随访'}if(type==='wait')x.opinion=basis;if(target)x.target=target;if(type==='decision')x.refs=Object.keys(evidence).filter(k=>evidence[k]===name);data.push(x);if(pos)insertAfter(id,pos);$('pop').close();selected=id;render();$('n'+id).scrollIntoView({block:'nearest'})}
function choose(id){if(follow96(get(id)))return toast('观察随访直接填写详情，无需添加方案');modal(get(id).type==='project'?'添加方案 · 择一采用':mode94(id)==='AND'?'添加方案 · 共同采用':'添加方案','<div class="info">'+esc(path(id).filter(y=>y.type!=='project').map(title).join(' › '))+'</div><input style="margin-top:12px" id="q" placeholder="搜索或输入方案名称，无需另写治疗类型"><div id="choices"></div><button class="primary full" id="custom">使用输入的方案名称</button>');let q=$('q');q.oninput=()=>{$('choices').innerHTML=templates.map(([c,n],i)=>n.toLowerCase().includes(q.value.trim().toLowerCase())?btn('<small>'+c+'</small>　'+n+'<b>＋</b>',"add("+id+",'plan',templates["+i+"][1])",'row template'):'').join('')};q.oninput();q.focus();$('custom').onclick=()=>q.value.trim()?add(id,'plan',q.value.trim()):q.focus()}
function library(){$('filters').innerHTML=['全部',...new Set(templates.map(t=>t[0]))].map(c=>btn(c,"category=this.textContent;library()",category===c?'primary':'')).join('');$('list').innerHTML=templates.map(([c,n],i)=>(category==='全部'||category===c)&&n.toLowerCase().includes(filterText.trim().toLowerCase())?btn(n+'<b>＋</b>','use('+i+')','row template'):'').join('')||'<small>无匹配模板，可在路径中添加自定义方案</small>'}
function reaches(i,j){return i===j||kids(i).some(x=>reaches(x.target||x.id,j))}
function selectBox(k,arr,v){return '<select name="'+k+'">'+arr.map(s=>'<option '+(s===v?'selected':'')+'>'+s+'</option>').join('')+'</select>'}
function moveNode(d){let x=get(selected);if(x.type==='plan'&&plans(x.parent).length===1)x=get(x.parent);let a=kids(x.parent),y=a[a.indexOf(x)+d];if(!y)return toast('已到同级边界');snapshot();let i=data.indexOf(x),j=data.indexOf(y);[data[i],data[j]]=[y,x];render()}
function issues(){let out=[];for(let x of data){let i=x.id,c=kids(i);if([...(x.refs||[]),...(x.past||[])].some(k=>!evidence[k]))out.push([i,'关联依据已移除，请重新核对']);if(['decision','branch','stage','wait'].includes(x.type)&&!x.name.trim())out.push([i,x.type==='wait'?'请填写处置内容':'请填写节点内容']);if(['group','plan'].includes(x.type)){

 if(!x.name.trim())out.push([i,'请填写名称'])
 if(care102(x)){
 if(!x.refs.some(k=>titles[k]))out.push([i,'请选择针对的临床问题'])
 if(!has92(intervention102(x)))out.push([i,'请填写具体干预措施'])
 }else if(x.type==='plan'&&!x.types?.length)out.push([i,'请补充治疗类型'])
}if(!follow96(x)&&!x.continue_path&&!c.length&&['branch','stage','decision','group'].includes(x.type))out.push([i,'缺少'+({group:'治疗阶段',branch:'分支结果',stage:'阶段内容',decision:'条件分支'}[x.type])]);if(x.type==='decision'&&new Set(c.map(y=>y.name)).size<c.length)out.push([i,'存在同名条件']);if(plans(i).length!==new Set(plans(i).map(y=>y.name)).size)out.push([i,'同一位置重复添加方案'])}for(const x of owners9())if(!has92(x.opinion))out.push([-x.id,'治疗决策依据待填写']);return out}
function check(){review92()}
function nodeTools(x){
 if(x.type!=='plan')return priority103(x)
 const p=get(x.parent),multi=plans(p.id).length>1
 return priority103(x)+'<div class="toolbox"><div class="row toolRow">'+btn('时间安排',plans(p.id).some(q=>q.individualTiming94!==undefined)?'timingForm94('+x.id+')':'timingDialog('+p.id+')')+'<small class="grow">'+esc(timing94(x)||'未明确')+'</small></div>'+
 '</div>'
}
function pathNode(x,html){
 const addable=insertionOptions(x).length>0&&kids(x.id).length>0
 const label=insertionOptions(x)[0]?.[0]||'添加'
 const anchor=(extra,txt,tooltip)=>'<button type="button" class="edgeBtn '+(extra?'edgeMore':'edgeAdd')+'" title="'+tooltip+'" aria-label="'+esc(nodeLabel(x)+' '+title(x)+' · '+tooltip)+'" aria-expanded="false" onclick="pathMenu(event,this,'+x.id+','+extra+')">'+txt+'</button>'
 return '<div class="nodeWrap">'+html+select94(x)+'<div class="edgeArea">'+(addable?anchor(false,'＋',label):'')+anchor(true,'⋯','移动或移除')+'</div></div>'
}
let anchorBtn=null
function dismissMenu(restore=false){
 const old=anchorBtn
 if(!old)return
 anchorBtn=null
 old.setAttribute('aria-expanded','false')
 old.closest('.nodeWrap,.v7line,.gap93')?.classList.remove('opened')
 $('pathMenuBox').hidden=true
 if(restore)old.focus({preventScroll:true})
}
function pathMenu(event,trigger,id,extra){
 event.stopPropagation()
 if(trigger===anchorBtn){dismissMenu(true);return}
 dismissMenu()
 const x=get(id)
 const options=extra?[['上移',()=>{selected=id;moveNode(-1);edit()}],['下移',()=>{selected=id;moveNode(1);edit()}],['移除'+nodeLabel(x),()=>removeNode(id)]]:insertionOptions(x)
 if(extra&&!(x.type==='branch'&&inside(id)&&kids(id).length)&&(view7==='rows'||!kids(id).length&&x.type!=='branch'))options.unshift(...insertionOptions(x).slice(count7(x)))
 if(options.length===1){options[0][1]();return}
 showMenu93(trigger,nodeLabel(x)+' · '+title(x),options)
}
function showMenu93(trigger,caption,options){
 const box=$('pathMenuBox')
 anchorBtn=trigger
 trigger.setAttribute('aria-expanded','true')
 trigger.closest('.nodeWrap,.v7line,.gap93').classList.add('opened')
 box.innerHTML='<small>'+esc(caption)+'</small>'
 options.forEach(([label,fn])=>{
 let b=document.createElement('button');b.type='button';b.textContent=label
 if(label.startsWith('移除'))b.className='red'
 b.onclick=()=>{dismissMenu();fn()}
 box.appendChild(b)
 })
 box.hidden=false
 const r=trigger.getBoundingClientRect(),w=box.offsetWidth,h=box.offsetHeight
 box.style.left=Math.max(8,Math.min(innerWidth-w-8,r.left-8))+'px'
 box.style.top=Math.max(8,Math.min(innerHeight-h-8,r.bottom+h+10<innerHeight?r.bottom+5:r.top-h-5))+'px'
 box.querySelector('button').focus({preventScroll:true})
}
document.addEventListener('pointerdown',e=>{if(anchorBtn&&!$('pathMenuBox').contains(e.target)&&!anchorBtn.contains(e.target))dismissMenu()},true)
document.addEventListener('focusin',e=>{if(anchorBtn&&!$('pathMenuBox').contains(e.target)&&anchorBtn!==e.target)dismissMenu()})
document.addEventListener('keydown',e=>{
 if(!anchorBtn)return
 if(e.key==='Escape'){e.preventDefault();dismissMenu(true)}
 if(['ArrowUp','ArrowDown'].includes(e.key)){
 e.preventDefault();const buttons=[...$('pathMenuBox').querySelectorAll('button')]
 buttons[(buttons.indexOf(document.activeElement)+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length].focus()
 }
})
window.addEventListener('resize',()=>dismissMenu())
document.addEventListener('scroll',e=>{if(e.target!==$('pathMenuBox'))dismissMenu()},true)


function inlineEdit(id){
 pick(id)
 if(innerWidth>760){
 const pane=$('editor')
 if(pane.getBoundingClientRect&&pane.getBoundingClientRect().top>innerHeight-230)pane.scrollIntoView({block:'start'})
 }
}
function toggleSpace(){
 const grid=document.querySelector('.grid')
 const wide=grid.classList.toggle('wideView')
 $('space').textContent=wide?'显示左栏':'收起左栏'
}
function applyFields(f,x,stage){
 if(management101(x))x.management101=true
 const values=new FormData(f)
 for(let [k,v] of values)if(!['refs','past','sources'].includes(k))x[k]=v
 if(f.elements.membership){
 if(x.membership==='未标注')delete x.membership
 if(x.membership!=='其他整体计划')delete x.other
 }
 x.refs=management101(x)?[]:values.getAll('refs')
 if(stage&&!management101(x)){
 x.past=values.getAll('past')
 }
 const s=$('refsSummary')
 if(s)s.textContent='关联依据 · '+(x.refs.join('、')||'选择')
 render(true)
}

function nodeLabel(x){
 const t=x.type
 return ({group:'整体计划',stage:'阶段',decision:'决策点',branch:'分支 '+(kids(x.parent).filter(y=>y.type==='branch').findIndex(y=>y.id===x.id)+1),plan:'方案',ref:'转至',wait:'其他处置'})[t]||''
}
function overview(live=false){
 const arrow='<span class="pathArrow">→</span>'
 const blank='<small class="gold">待补充</small>'
 function unit(x){
 const status=x.type==='branch'?x.status:''
 const note=follow96(x)?short96(x):x.type==='stage'&&!groupOf(x)&&belongs(x)&&belongs(x)!=='无关联整体计划'?belongs(x):''
 const interaction=live?'id="n'+x.id+'" aria-pressed="'+(selected===x.id)+'" title="点击编辑'+nodeLabel(x)+'" onclick="inlineEdit('+x.id+')"':'title="定位并编辑" onclick="jump('+x.id+')"'
 const html=(live?starButton(x):'')+'<button type="button" class="unit u-'+x.type+'" '+interaction+'><span>'+nodeLabel(x)+'</span><b>'+(live?'':rankTag(x))+badge103(x)+direct103(x)+esc(title(x)||'未命名')+mark99(x)+'</b>'+(status?'<em>'+esc(status)+'</em>':'')+(note?'<em>'+esc(note)+'</em>':'')+'</button>'
 return live?pathNode(x,html):html
 }
 function options(x){
 const rows=plans(x.id)
 return '<div class="pathChoices" '+(live?'id="n'+x.id+'"':'')+'>'+(rows.map(p=>unit(p)+(p.individualTiming94?'<small>时间 · '+esc(p.individualTiming94)+'</small>':'')).join('<div class="pathOr">或</div>')||blank)+(x.timing?'<small>时间 · '+esc(x.timing)+'</small>':'')+'</div>'
 }
 const row=(body,extra='')=>'<div class="pathRow '+extra+'">'+body+'</div>'
 function walk(x,prefix=''){
 const c=kids(x.id),head=prefix+unit(x),emptyAction=live?'<div class="emptyActions93">'+main93(x)+'</div>':blank
 if(x.continue_path)return row(head)+skip103(x,live)
 if(x.type==='decision'||x.type==='group'){
 return row(head,x.type==='decision'?'question':'overall')+'<div class="pathNest">'+(sequence(c)||emptyAction)+'</div>'
 }
 if(x.type==='project')return row(prefix+options(x))
 if(follow96(x)||x.type==='wait'||x.type==='ref'||x.type==='plan')return row(head)
 const pieces=c.filter(y=>y.type==='project'),other=c.filter(y=>y.type!=='project')
 let body
 if(pieces.length===1&&!other.length)body=row(head+arrow+options(pieces[0]))
 else if(x.type==='branch'&&c.length===1&&['stage','wait','ref'].includes(c[0].type))body=walk(c[0],head+arrow)+(live?gap93(c[0]):'')
 else if(!c.length)body=row(head)+emptyAction
 else{
 body=row(head+(!live&&pieces.length>1?'<small class="green">共同采用 · '+pieces.length+' 项</small>':''))
 body+='<div class="pathNest">'+sequence(c)+'</div>'
 }
 if(x.type==='stage'&&!management101(x)&&x.start)body+='<small class="pathNote">启动条件　'+esc(x.start)+'</small>'
 if(x.type==='stage'&&!management101(x)&&x.past?.length)body+='<small class="pathNote">已完成　'+x.past.map(k=>esc(evidence[k])).join('、')+'</small>'
 if(live)body+=local103(x)
 return x.type==='branch'?'<div class="route">'+body+'</div>':body
 }
 function sequence(nodes){
 let seen=0,items=0
 return nodes.map(x=>{
 let conn=''
 if(x.type==='project'&&items++)conn='<span class="andWord">且</span>'
 if(['stage','group','decision'].includes(x.type)&&!inside(x.parent)&&seen++)conn='<div class="pathNext">'+(x.flow==='同步开展'?'∥ 同步开展':'↓ 后续')+'</div>'
 return conn+walk(x)+(live?gap93(x):'')
 }).join('')
 }
 return '<div class="overview">'+(sequence(kids(0))||'<p class="empty">暂无治疗路径</p>')+'</div>'
}
function preview(full=true){
 const counts=['decision','branch','stage','plan'].map(t=>data.filter(x=>x.type===t||(t==='plan'&&follow96(x))).length+' 个'+({decision:'决策点',branch:'分支',stage:'阶段',plan:'方案'})[t]).join('　')
 const nav='<div class="row pathNav">'+btn('路径总览','preview(false)',full?'':'primary')+btn('完整标注','preview(true)',full?'primary':'')+'<span class="grow"></span><small>'+counts+'</small></div>'
 modal('完整标注　'+code+' · '+'乳腺癌',(full?((tree(0,true))||'暂无标注'):overview())+'<div class="row pathFoot"><small class="grow">'+(full?'医生填写原文':'点击节点返回编辑　·　箭头表示路径，且表示共同采用，或表示择一')+'</small>'+btn('结构检查','check()')+btn('导出 JSON','window.workbench.exportAll()','primary')+'</div>')
 $('pop').classList.add('pathModal');$('pop').scrollTop=0
}

let view7='rows',last7=null
const closed7=new Set()
function reveal7(i){if(get(i))path(i).slice(0,-1).forEach(a=>closed7.delete(a.id))}
function switchView(mode){
 if(view7===mode)return
 view7=mode
 render(true)
 const visible=get(Math.abs(selected))&&path(Math.abs(selected)).reverse().find(a=>mode==='path'||!closed7.has(a.parent)&&!path(a.id).slice(0,-1).some(x=>closed7.has(x.id)))
 if(visible)$('n'+visible.id)?.scrollIntoView({block:'nearest'})
}
function fold7(i){
 if(closed7.has(i))closed7.delete(i);else closed7.add(i)
 render(true)
}
function foldAll7(){
 const expand=data.some(x=>closed7.has(x.id))
 closed7.clear()
 if(!expand)data.filter(x=>x.type!=='project'&&kids(x.id).length).forEach(x=>closed7.add(x.id))
 render(true)
}
function count7(x){return x.type==='branch'?kids(x.id).length?(inside(x.id)?0:1):4:['group','stage'].includes(x.type)?2:1}
function add7(i,j){insertionOptions(get(i))[j][1]()}
function rows7(parent){
 return kids(parent).map((x,k)=>{
 const i=x.id,t=x.type
 if(t==='project')return '<div id="n'+i+'">'+rows7(i)+'</div>'
 const nested=kids(i).length>0,shut=nested&&closed7.has(i),active=selected===i
 const below=shut?data.filter(a=>a.id!==i&&path(a.id).some(z=>z.id===i)):[]
 const names=below.filter(a=>a.type==='plan'||follow96(a)).map(a=>a.name)
 const summary=shut?'<small class="summary7">'+(below.some(n=>n.p0)?'<strong class="p0103">含 P0</strong> ':'')+esc(names.length?names.length+' 个方案 · '+names.join('、'):kids(i).length+' 个子项')+'</small>':''
 const actions=main93(x)
 const meta=[];if(follow96(x)&&short96(x))meta.push(short96(x))
 if(k&&['group','stage','decision'].includes(t)&&!inside(parent))meta.push(x.flow==='同步开展'?'∥ 同步':'↓ 后续')
 if(t==='branch'&&x.status)meta.push(x.status)
 if(t==='stage'&&!groupOf(x)&&belongs(x)&&belongs(x)!=='无关联整体计划')meta.push(belongs(x))

 if(t==='plan'){
 const p=get(parent),list=projects(p.parent)


 if(timing94(x))meta.push(timing94(x))
 }
 const toggle=nested?'<button class="fold7" aria-expanded="'+!shut+'" aria-label="'+(shut?'展开':'收起')+esc(title(x))+'" onclick="fold7('+i+')">'+(shut?'▸':'▾')+'</button>':'<span class="dot7">·</span>'
 return '<div class="v7line '+(!nested&&insertionOptions(x).length>1?'emptyBtns93 ':'')+(active?'chosen7':below.some(a=>a.id===selected)?'contains7':'')+'">'+toggle+
 starButton(x)+'<button class="choose7" id="n'+i+'" aria-pressed="'+active+'" onclick="inlineEdit('+i+')"><span class="kind7 k7'+t+'">'+nodeLabel(x)+'</span><span class="name7">'+(t==='plan'&&k&&canRank(x)?'<em class="or71">或</em>':t==='plan'&&projects(get(parent).parent)[0]!==get(parent)?'<em class="and94">且</em>':'')+badge103(x)+direct103(x)+esc(title(x)||'未命名')+mark99(x) +meta.map(m=>'<em>'+esc(m)+'</em>').join('')+summary+'</span></button>'+select94(x)+
 '<div class="actions7">'+actions+'<button aria-label="更多操作" title="更多操作" aria-expanded="false" onclick="pathMenu(event,this,'+i+',true)">⋯</button></div></div>'+
 (nested&&!shut?'<div class="nest7">'+rows7(i)+local103(x)+'</div>':'')+skip103(x,true)+gap93(x)
 }).join('')
}
function panel7(){
 if(last7!==selected){reveal7(Math.abs(selected));last7=selected}
 const rows=view7==='rows'
 $('rows7').setAttribute('aria-pressed',String(rows))
 $('path7').setAttribute('aria-pressed',String(!rows))
 $('fold7').hidden=!rows||!data.length
 $('fold7').textContent=data.some(x=>closed7.has(x.id))?'全部展开':'全部收起'
 $('guide').hidden=!data.length
 $('tree').innerHTML=!data.length?empty93():rows?rows7(0):overview(true)
}

function showReview96(id){
 jump(id)
 const box=$('planForm').querySelector('textarea[name="review"]')
 if(box){box.closest('details').open=true;box.scrollIntoView({block:'nearest'});box.focus({preventScroll:true})}
}
function urgent103(){
 const urgent=data.filter(x=>x.p0)
 if(urgent.length===1)return jump(urgent[0].id)
 modal('P0 紧急优先处理',urgent.map(n=>btn(esc(path(n.id).filter(z=>z.type!=='project').map(title).join(' › '))+' ↗','jump('+n.id+')','full')).join(''))
}
function shortcuts95(){
 const groups=[['放疗',p=>p.types?.includes('放疗')],['内分泌治疗',p=>p.types?.includes('内分泌治疗')],['支持与管理',p=>care102(p)]]
 const links=groups.map(([label,test])=>{
 const p=data.find(n=>n.type==='plan'&&test(n))
 return p?btn(label,'jump('+p.id+')'):''
 }).filter(Boolean)
 const review=data.find(p=>p.type==='plan'&&p.types?.includes('化疗')&&p.review);if(review)links.splice(1,0,btn('评估与后续','showReview96('+review.id+')'));const f=data.find(follow96);if(f)links.unshift(btn('观察随访','jump('+f.id+')'))
 const urgent=data.filter(p=>p.p0);if(urgent.length)links.unshift(btn('P0 定位'+(urgent.length>1?'（'+urgent.length+'）':''),'urgent103()'))
 return links.length?'<small>快速查看</small> '+links.join(' · '):''
}
function render(keepEditor=false){dismissMenu();const structural=issues().filter(a=>a[0]>0);let n=structural.length;panel7();summary9();$('counts').textContent=['decision','branch','stage','plan'].map(t=>data.filter(x=>x.type===t||(t==='plan'&&follow96(x))).length+' '+nodeLabel({type:t,parent:0}).split(' ')[0]).join(' · ');$('guide').innerHTML=n?'<div class="hint row"><span class="grow">还有 '+n+' 处待补充 · '+esc(get(Math.abs(structural[0][0])).name)+' · '+structural[0][1]+'</span>'+btn('定位 ↘','jump('+structural[0][0]+')')+'</div>':shortcuts95()||'<small>' + (data.some(x=>x.type==='group')?'在阶段之间点 ＋ 插入，计划内和路径末尾可分别追加。':'多个方案默认择一。切换为「共同采用」后，所有方案都开展。')+'</small>';$('stats').textContent=['decision','stage','plan'].map(t=>data.filter(x=>x.type===t||(t==='plan'&&follow96(x))).length+' 个'+labels[t]).join('　');$('quality').textContent=n?'结构检查 · '+n+' 项':data.length?'✓ 结构检查通过':'路径为空';$('undoBtn').disabled=!stack.length;if(!keepEditor)edit();window.workbench.save({data,selected,completed92},result());$('save').textContent='本次编辑已同步至工作台'}
function refreshEvidence(){ $('facts').innerHTML=factList()||'<small>可在上一步补充临床结论和待补充事项。</small>';render() }
function jumpToDecision(){const n=data.find(x=>x.type==='decision'&&x.refs.includes('M001'));if(n){jump(n.id);if(innerWidth>760&&n.id===5)window.scrollTo(0,0)}else toast('当前路径未关联 M001')}
$('restore').hidden=!window.workbench.seed.length;library();refreshEvidence()
