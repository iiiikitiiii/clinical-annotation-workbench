import type {
  Annotations, CancerConfig, CaseData, ClinicalCodes, ClinicalPart, ClinicalSelection, Fact, Gap, Judgment, MissingInfo, Path, Placement, Plan,
  PlanTemplate, Reference, Review, Route, SafetyNote, Stage, Step, ExistingIssue, PlanUse, TreatmentLocation,
} from './types';

interface EditorCallbacks {
  render(): void;
  refreshPlans(): void;
  navigate(step: Step, id?: string): void;
  toast(message: string): void;
}

// React 只通过此接口调用路径编辑器和病例序列化器。原始报告及各标注字段不另建副本。
export interface AnnotationEditor {
  connect(callbacks: EditorCallbacks): void;
  data: CaseData;
  state: Annotations;
  facts: Fact[];
  review: Review & { beforeDeletion: Map<string, Fact['action']> };
  captureDraft(): string;
  uiOpen: Record<string, boolean>;
  CANCERS: string[];
  clinicalCategories: string[];
  diagnosisCategory: string;
  clinicalCodes: ClinicalCodes;
  isDiagnosis(j: Judgment): boolean;
  diagnosisInput(j: Judgment): string;
  editDiagnosis(j: Judgment, value: string): void;
  hasJudgmentText(j: Judgment): boolean;
  clinicalSuggestion<K extends ClinicalPart>(part: K): (NonNullable<CaseData['clinicalDraft']>[K] &
    { sources: (Fact | undefined)[]; changed: boolean }) | undefined;
  initialClinicalSelection(prefill: boolean): ClinicalSelection;
  clinicalText(j: Judgment): string;
  JUDGMENT_CERTAINTIES: [string, string][];
  JUDGMENT_BASIS_TYPES: Record<string, string>;
  JUDGMENT_BASIS_HELP: Record<string, string>;
  JUDGMENT_BASIS_FIELDS: Record<string, [string, string, string, string]>;
  referencesByCancer: Record<string, Reference[]>;
  PLAN_TYPES: Record<string, string[]>;
  TYPE_FIELDS: Record<string, string[]>;
  RECOMMENDATION_GRADES: string[];
  RX_ACTIONS: string[];
  RX_RECOVER: string[];
  PATH_TPL: Record<string, { scenario?: string; name: string; stages: string[] }[]>;
  canLinkJudgmentFact(fact: Fact): boolean;
  createJudgment(): string;
  hasMissingInfoContent(item: MissingInfo): boolean;
  referencedMissingInfo(): Set<string>;
  replaceMissingInfo(rows: (Pick<MissingInfo, 'item' | 'insufficiency' | 'decisionImpact'> & { id?: string })[]): void;
  createExistingIssue(): string;
  hasIssueContent(issue: ExistingIssue): boolean;
  delJ(index: number): void;
  moveJ(index: number, delta: number): void;
  jDone(item: Judgment): boolean;
  needsJudgmentGap(item: Judgment): boolean;
  activeJudgmentGaps(item: Judgment): Gap[];
  nextJudgmentGapId(item: Judgment): string;
  clearBranchSources(ids: string[]): void;
  cfg(): CancerConfig;
  newPlanFromTemplate(template: PlanTemplate): void;
  addBlankPlan(): void;
  delP(index: number): void;
  stagePlanName(id: string, plan: Plan): string;
  setPathPlanName(plan: Plan, value: string): void;
  cardSceneOptions(plan: Plan): string[];
  safetyTargets(plan: Plan): [string, string][];
  coveredSafety(plan: Plan): SafetyNote[];
  planSafetyReference(plan: Plan): string;
  needsTemplateReview(plan: Plan): boolean;
  planIncludesDrugs(plan: Plan): boolean;
  planSummaryMeta(plan: Plan, fixed?: Plan): string;
  stageRouteHeadings(path: Path): Route;
  planLocationsById(routes: Map<string, Route>): Map<string, Placement[]>;
  setTreatmentScenario(value: string): void;
  treatmentLocations(): Map<string, TreatmentLocation>;
  treatmentLocation(pid: string, sid: string): TreatmentLocation | undefined;
  attachStagePlan(pathId: string, stageId: string, source: { planId: string } | { template: PlanTemplate }, branchKey?: string): void;
  treatmentEditorHTML(routes: Map<string, Route>): string;
  mountStages(container: HTMLElement): void;
  unmountStages(): void;
  netRefresh(): void;
  netSnapshotOpen(): void;
  openPlanStage(path: string, stage: string): void;
  openPlanCard(id: string, edit?: boolean, pathId?: string, stageId?: string, key?: string, inList?: boolean): void;
  closePlanView(): void;
  planUsesById(): Map<string, PlanUse[]>;
  currentPlanView(index?: Map<string, PlanUse[]>): { plan: Plan; use?: PlanUse; places: PlanUse[]; inList: boolean } | null;
  planForUse(plan: Plan, use?: PlanUse): Plan;
  updatePlanUse(plan: Plan, use: PlanUse, model: Plan): void;
  stageScenario(path: Path, stage: Stage): string;
  pathPlanIds(path: Path): Set<string>;
  addRestriction(path: Path, from: string, to: string, reason: string): string;
  relDel(pid: string, rid: string): void;
  hoverPathStage(row: HTMLElement, event: PointerEvent): void;
  exitStageHover(row: HTMLElement): void;
  leaveStageLane(lane: HTMLElement, event: PointerEvent): void;
  clickPathStage(row: HTMLElement, event: MouseEvent): void;
  setStageView(row: HTMLElement, view: 'closed' | 'pinned' | 'peek'): void;
  pinnedStageRows: Set<string>;
  renderRubrics(): void;
  loadCaseRubricExample(): Promise<void>;
  updateTreatment103(value:NonNullable<Annotations["treatment103"]>): void;
  exportCaseJSON(): void;
}

declare global {
  interface Window { annotationEditor: AnnotationEditor }
}
export const editor = window.annotationEditor;
if (!editor) throw new Error('病例或编辑器加载失败，请检查 cases 和 assets 目录。');
export const { data, state, facts, review } = editor;
