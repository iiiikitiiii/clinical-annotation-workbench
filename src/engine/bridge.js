// 路径图仍使用原生拖放与表单事件。跨页面跳转和列表更新统一交给 React，
// 只在结构变化后重绘编辑器，输入中保留光标、选区和未提交的分支草稿。
let ui;
function render(){netSnapshotOpen();ui.render()}
function toast(message){ui.toast(message)}
function goStep(step){ui.navigate(step)}
function jumpTo(step,id){ui.navigate(step,id)}
function refreshPlanBranchViews(){ui.refreshPlans()}

function mountStages(container){
  const lane=container.querySelector('.pz-lane[data-review-list]');
  if(!lane)return;
  lane.querySelectorAll('.pz-stage').forEach(syncStagePlanRefs);
  bindStageOrder(lane);
}
function unmountStages(){
  if(disposeStageOrder)disposeStageOrder();
  if(stageHoverTarget)exitStageHover(stageHoverTarget);
  clearTimeout(stageScrollTimer);
  deferredStageLane=null;
}

// 和导出函数共用上面的记录。入口已校验当前病例全部 HTML，原文不打入通用资源。
window.annotationEditor={
  connect(callbacks){ui=callbacks},
  data:workbenchCase,state,facts,review,uiOpen,
  captureDraft,restoreDraft,
  isDiagnosis,diagnosisInput,editDiagnosis,hasJudgmentText,clinicalSuggestion,initialClinicalSelection,
  CANCERS,diagnosisCategory,clinicalCategories,clinicalCodes,clinicalText,JUDGMENT_CERTAINTIES,JUDGMENT_BASIS_TYPES,JUDGMENT_BASIS_HELP,
  JUDGMENT_BASIS_FIELDS,referencesByCancer,PLAN_TYPES,TYPE_FIELDS,RECOMMENDATION_GRADES,RX_ACTIONS,RX_RECOVER,PATH_TPL,
  canLinkJudgmentFact,createJudgment,replaceMissingInfo,referencedMissingInfo,delJ,moveJ,
  createExistingIssue,hasIssueContent,
  jDone,hasMissingInfoContent,needsJudgmentGap,activeJudgmentGaps,nextJudgmentGapId,clearBranchSources,
  cfg,newPlanFromTemplate,addBlankPlan,delP,stagePlanName,setPathPlanName,cardSceneOptions,
  planUsesById,currentPlanView,closePlanView,planForUse,updatePlanUse,stageScenario,pathPlanIds,addRestriction,relDel,
  safetyTargets,coveredSafety,planSafetyReference,needsTemplateReview,planIncludesDrugs,planSummaryMeta,stageRouteHeadings,planLocationsById,
  setTreatmentScenario,treatmentLocations,treatmentLocation,attachStagePlan,treatmentEditorHTML,mountStages,unmountStages,
  netRefresh,netSnapshotOpen,openPlanStage,openPlanCard,hoverPathStage,clickPathStage,leaveStageLane,
  exitStageHover,setStageView,pinnedStageRows,renderRubrics,loadCaseRubricExample,updateTreatment103,exportCaseJSON
};
