export type Step = 1 | 2 | 3 | 4;
export type Page = Step | 'B';
export type Usage = 'explicit' | 'analysis_only';
export type ReviewStatus = 'pending' | 'confirmed' | 'corrected' | 'rejected';
export type FactStatus = 'confirmed' | 'pending_result' | 'not_done';

export interface Fact {
  id: string;
  type: string;
  text: string;
  verbatim: string;
  src: string;
  reportId?: string;
  reportTitle?: string;
  reportSection?: number;
  status: FactStatus;
  action: ReviewStatus;
  report_usage?: Usage;
}

export type FactField = 'type' | 'text' | 'verbatim' | 'status';
export type Draft = Partial<Pick<Fact, FactField>>;
export interface Review {
  drafts: Map<string, Draft>;
  newId: string | null;
  reportId: string;
  section: number | null;
}

export interface Report {
  id: string;
  title: string;
  label: string;
  date: string;
  html: string;
}
export interface CaseEntry {
  id: string;
  source: string;
  count: number;
  example: boolean;
  simulated?: true;
  // 记录病例发布时的起点，和当前草稿、医生复核进度相互独立。
  start?: 'ai' | 'facts';
}
export type TNMRow = { type: string; t: string; n: string; m: string; group: string };
export type SubtypeRow = { site: string; molecular: string; pathology: string };
export type ClinicalRows = { stage: TNMRow; subtype: SubtypeRow };
export type ClinicalPart = keyof ClinicalRows;
export type ClinicalSelection = {
  stage: TNMRow[];
  subtype: SubtypeRow[];
  // 区分医生主动采用的分期、分型与仅显示在选择框内的模型建议。
  included?: Partial<Record<ClinicalPart, true>>;
  // 逐行记录医生改过或核对过的字段。只在草稿保留，原始结构化行的格式不变。
  annotated?: Record<ClinicalPart, string[][]>;
  insertion?: { at: number; separator: boolean } | null;
};
export type ClinicalOptions = { [K in ClinicalPart]: Record<keyof ClinicalRows[K], string[]> };
export interface ClinicalCodes {
  pending: string;
  blank<K extends ClinicalPart>(part: K): ClinicalRows[K];
  options(cancer: string): ClinicalOptions;
  format<K extends ClinicalPart>(part: K, rows: ClinicalRows[K][]): string;
}

export interface CaseData extends Omit<CaseEntry, 'count'> {
  online?: { materialHash: string; revision: number; updatedAt: string | null };
  catalog: CaseEntry[];
  visitDate: string;
  reports: Report[];
  machineReport: string;
  clinicalDraft?: { cancer: string } & {
    [K in ClinicalPart]: { rows: ClinicalRows[K][]; factIds: string[] }
  };
}

export interface Reference {
  name: string;
  url: string;
  type: string;
  publicationYear?: number;
}
export interface Basis {
  type: string;
  name: string;
  location: string;
  level?: string;
}
export interface BasisEntry {
  basis?: Basis;
  basisDrafts?: Record<string, Basis>;
}
export interface WithBasis extends BasisEntry {
  id: string;
  additionalBases?: BasisEntry[];
}
export interface Gap {
  id: string;
  item: string;
  accept: string;
}
export interface MissingInfo extends WithBasis {
  item: string;
  insufficiency: string;
  decisionImpact: string;
}
export interface Judgment extends WithBasis {
  facts: string[];
  text: string;
  fixed?: true;
  clinicalByCancer?: Record<string, ClinicalSelection>;
  category: string;
  reason: string;
  certainty: string;
  gaps: Gap[];
}
export interface PlanTemplate {
  name: string;
  type: string;
  subtypes: string[];
  scenario: string;
  evidence: string;
  basis?: Basis;
  checks: { baseline: string; monitor: string; ref: string };
  level?: string;
  context?: string;
  detail?: Record<string, string>;
  drugs?: Record<string, string>[];
}
export interface CancerConfig {
  templates: PlanTemplate[];
  scenarios: string[];
}
export interface SafetyRule {
  ae: string;
  grade: string;
  trigger: string;
  action: string;
  recover: string;
}
export interface ExistingIssue {
  id: string;
  problem: string;
  action: string;
  management: string;
  planIds: string[];
}
export interface SafetyNote {
  id: string;
  text: string;
  subject: string;
  stageName?: string;
  planIds?: string[];
}
export type Drug = Record<string, string> & { safetyKey: string };
export type Details = Record<string, Record<string, string>>;
export interface Plan extends WithBasis {
  facts: string[];
  text: string;
  scenario: string;
  plan_type: string;
  subtypes: string[];
  subtype_link?: string;
  type_confirmed: boolean;
  details: Details;
  drugs: Drug[];
  drugSeq?: number;
  intent?: string;
  tier?: string;
  evidence?: string;
  contra?: string;
  reasoning: string;
  adjustment?: string;
  basedOn: string[];
  safetyNotes: SafetyNote[];
  safetySeq?: number;
  safetyCases: Record<string, { baseline: string; monitor: string }>;
  safetyRules: SafetyRule[];
}
// 存储中的旧阶段行持有任务内容，独立的阶段顺序表通过这两个编号引用它。
export interface TreatmentTaskRef { pid: string; sid: string }
export interface TreatmentPhase { id: string; name: string; order?: number; tasks: [TreatmentTaskRef] }
export interface TreatmentLocation extends TreatmentTaskRef {
  number: number;
  phase: TreatmentPhase;
  label: string;
}
export interface Stage {
  id: string;
  name: string;
  plans: string[];
  scenario?: string;
  decisionMode?: '方向未定' | '条件分支' | '方案明确';
  basedOn?: string[];
  ref?: string;
}
export interface Path {
  id: string;
  name: string;
  stages: Stage[];
  scenario?: string;
  // 只有安全禁忌是成对约束，治疗组合按任务或分支保存完整顺序。
  relations: Array<{ id: string; param?: string; note?: string } & (
    { type: 'contraindicated'; safety: true; from: string; to: string } |
    { type: 'alternative' | 'concurrent' | 'sequential'; stage_id: string; plan_ids: string[];
      missing_id?: string; outcome_id?: string; node_id?: string; edge_id?: string }
  )>;
}
export interface PlanUse {
  path: Path;
  stage: Stage;
  key: string;
  label: string;
  draft: boolean;
  owner: { planUses?: Record<string, Partial<Plan>> };
}
export interface Placement {
  path: Path;
  stage: Stage;
  conditions: { source: string; result: string }[];
}
export interface Route {
  rows: { stage: Stage; depth: number; number: number }[];
  planIds: Map<string, Set<string>>;
  branches: Map<string, { key: string; label: string; ids: string[]; draft: boolean }[]>;
}
export interface Annotations {
  treatment103?: {draft: {data:unknown[],selected:number,completed92:string},result:Record<string,unknown>};
  mode: 'A' | 'B';
  step: Step;
  cancer: string;
  scenario: string;
  judgments: Judgment[];
  missingInformation: MissingInfo[];
  existingIssues: ExistingIssue[];
  paths: Path[];
  treatmentStages?: TreatmentPhase[];
  plans: Plan[];
  activePath: string;
  collapsed: Record<string, boolean>;
}
