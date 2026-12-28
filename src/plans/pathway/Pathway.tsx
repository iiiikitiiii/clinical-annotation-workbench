import { useLayoutEffect, useRef } from 'react';
import { data, editor, facts, state } from '../../engine';
import { examplePath, templates } from './breast';
import shell from './shell.html?raw';
import css from './editor.css?raw';
import program from './editor.js?raw';

// 独立文档隔离原型的布局和快捷键。只注入静态代码，病例数据经对象传递。
const source = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>'+css+'</style></head><body>'+shell+'</body></html>';
type Draft = NonNullable<typeof state.treatment103>;
type Frame = Window & { workbench?: ReturnType<typeof bridge>, jumpToDecision?:()=>void, refreshEvidence?:()=>void };
function references() {
  const evidence:Record<string,string> = {}, titles:Record<string,string> = {};
  for(const j of state.judgments.filter(j=>editor.hasJudgmentText(j))){
    evidence[j.id]=editor.clinicalText(j);
    titles[j.id]=j.category||'临床结论';
  }
  for(const m of state.missingInformation) if(m.item.trim()) evidence[m.id]=m.item;
  for(const f of facts) if(f.action!=='rejected' && f.text.trim()) evidence[f.id]=f.text;
  return { evidence,titles };
}

function bridge(){
  const seed = data.simulated && data.id==='sim-bc01' ? examplePath() : [];
  return {
    ...references(), code:data.id, seed, templates, presetTypes:templates.map(([type])=>[type]),
    draft:structuredClone(state.treatment103?.draft), exportAll:()=>editor.exportCaseJSON(),
    save(draft:Draft['draft'],result:Draft['result']){
      editor.updateTreatment103(structuredClone({draft,result}));
    }
  };
}

export function isPathway103(){
  // 保留已有旧版人工标注的编辑器，避免用空路径覆盖存量病例。
  return state.cancer==='乳腺癌' && Boolean(state.treatment103 || data.simulated ||
    (!state.plans.some(p=>p.text?.trim()) && !state.paths.some(p=>p.stages.length) &&
     !state.existingIssues.some(i=>i.problem.trim())));
}

let pending=false;
export function showDecision103(){
  const frame=document.querySelector<HTMLIFrameElement>('#pathway103')?.contentWindow as Frame|null;
  if(frame?.jumpToDecision) frame.jumpToDecision();
  else pending=true;
}

export function Pathway({active}:{active:boolean}){
  const ref=useRef<HTMLIFrameElement>(null);
  useLayoutEffect(()=>{
    const w=ref.current?.contentWindow as Frame|null;
    if(active && w?.workbench){
      const next=references();
      for(const key of ['evidence','titles'] as const){
        const target=w.workbench[key];
        for(const id in target) delete target[id];
        Object.assign(target,next[key]);
      }
      w.refreshEvidence?.();
    }
  },[active]);
  return <iframe id="pathway103" ref={ref} title="乳腺癌治疗路径标注" srcDoc={source}
    style={{display:active?'block':'none',border:0,width:'100%',height:'max(640px, calc(100vh - 238px))'}}
    onLoad={e=>{
      const w=e.currentTarget.contentWindow as Frame|null;
      if(!w || w.workbench || !w.document.getElementById('tree'))return;
      w.workbench=bridge();
      const script=w.document.createElement('script');
      const ready=()=>{if(pending){pending=false;w.jumpToDecision?.();}};
      // 内网站点只允许同源脚本。离线单文件由构建时嵌入的同一份源码启动。
      if(location.protocol==='file:'){
        script.textContent=program;
        w.document.body.append(script);
        ready();
      }else{
        script.src=new URL('assets/pathway.js',document.baseURI).href;
        script.onload=ready;
        script.onerror=()=>{w.document.body.textContent='方案编辑器加载失败，请检查站点的 assets/pathway.js 文件。';};
        w.document.body.append(script);
      }
    }}/>;
}
