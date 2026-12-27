import { flushSync } from 'react-dom';
import { create } from 'zustand';
import { editor, facts, state } from './engine';
import { pendingLine, pendingText } from './clinical/pendingText';
import type { Page, Step } from './types';

// 页面状态只在本次会话中存在，不写入病例、导出 JSON 或浏览器持久存储。
export const SHOW_RUBRIC_STEP = false;
export const stepNames = ['事实池校验', '临床结论标注', '方案标注', '负向 Rubric'] as const;
export const steps: Step[] = SHOW_RUBRIC_STEP ? [1, 2, 3, 4] : [1, 2, 3];

interface UI {
  page: Page;
  left: boolean;
  right: boolean;
  sidebarCollapsed: boolean;
  evidenceEnabled: boolean;
  rawReport: string | null;
  reportJump?: { id: string };
  factId: string;
  evidenceId: string;
  locateVersion: number;
  clinicalId: string;
  showAllClinical: boolean;
  selected: string[];
  templateGroup: string;
  trialViewed: boolean;
  revision: number;
  planVersion: number;
  factVersion: number;
  message: string;
  focusFact(id: string, locate?: boolean): void;
  toggleFact(id: string): void;
  refresh(): void;
  refreshFacts(): void;
  refreshPlans(): void;
}

export const useUI = create<UI>(set => ({
  page: 1, left: false, right: false, sidebarCollapsed: false, evidenceEnabled: true,
  rawReport: null, factId: editor.review.newId ?? editor.review.drafts.keys().next().value ??
    (facts.find(f => f.action === 'pending') ?? facts[0])?.id ?? '',
  evidenceId: '', locateVersion: 0, clinicalId: state.judgments[0]?.id ?? '',
  // 每次打开病例先聚焦首条，固定类别只约束编辑，不决定显示范围。
  showAllClinical: false, selected: [], templateGroup: '', trialViewed: false,
  revision: 0, planVersion: 0, factVersion: 0, message: '',
  focusFact: (id, locate = false) => set(s => ({
    factId: id, evidenceId: locate ? id : '',
    ...(locate && { sidebarCollapsed: false, evidenceEnabled: true, locateVersion: s.locateVersion + 1 }),
  })),
  toggleFact: id => set(s => ({
    selected: s.selected.includes(id) ? s.selected.filter(x => x !== id) : [...s.selected, id],
  })),
  refresh: () => set(s => ({ revision: s.revision + 1 })),
  refreshFacts: () => set(s => ({ factVersion: s.factVersion + 1 })),
  refreshPlans: () => set(s => ({ planVersion: s.planVersion + 1 })),
}));

let toastTimer: number;
export function toast(message: string) {
  clearTimeout(toastTimer);
  useUI.setState({ message });
  toastTimer = window.setTimeout(() => useUI.setState({ message: '' }), 1900);
}

export function navigate(step: Step, id?: string) {
  if (!steps.includes(step)) return;
  editor.netSnapshotOpen();
  const previous = useUI.getState().page;
  state.mode = 'A';
  state.step = step;
  // 整组事项只有一个翻条位置。方案中的 M 引用定位到框中对应的一行。
  const target = step === 2 && id?.startsWith('M') ? state.missingInformation.findIndex(row => row.id === id) : -1;
  if (target >= 0) id = 'pending';
  const pending = step === 2 && id === 'pending';
  if (id) state.collapsed[id] = false;
  flushSync(() => {
    useUI.setState({
      page: step,
      ...(step !== previous && { left: step === 2 || step === 3, right: false }),
      ...(id && step === 2 && { clinicalId: id }),
    });
    if (id && step === 1) useUI.getState().focusFact(id, true);
  });
  if (step !== previous && (step === 4 || previous === 4)) window.scrollTo(0, 0);
  if (!id) return;
  if (step === 3 && state.plans.some(p => p.id === id)) {
    editor.openPlanCard(id);
    return;
  }
  const card = document.getElementById('card-' + id);
  if (card) {
    if (pending) {
      const input = card.querySelector('textarea')!;
      input.focus({ preventScroll: true });
      if (target >= 0) {
        const start = target ? pendingText(state.missingInformation.slice(0, target)).length + 1 : 0;
        const line = pendingLine(state.missingInformation[target], target).split('\n', 1)[0];
        input.setSelectionRange(start + line.indexOf('、') + 1, start + line.length);
      }
    }
    card.scrollIntoView({ behavior: 'smooth', block: pending ? 'start' : 'center' });
    card.animate([{ outline: '3px solid #ffd666' }, { outline: '3px solid transparent' }], 2200);
  }
}

export function selectCancer(cancer: string) {
  if (cancer === state.cancer || !editor.CANCERS.includes(cancer)) return;
  editor.setTreatmentScenario('');
  state.cancer = cancer;
  useUI.setState(s => ({ templateGroup: '', revision: s.revision + 1 }));
  toast('已切换为 ' + cancer + '，指标库与方案模板已更新');
}

export function selectScenario(value: string) {
  if (value === state.scenario || !editor.cfg().scenarios.includes(value)) return;
  editor.setTreatmentScenario(value);
  useUI.setState(s => ({ templateGroup: '', revision: s.revision + 1 }));
}

// 旧路径编辑器在新增、拖动和保存后会立即定位到目标行，仅此类操作需要同步提交。
editor.connect({
  render: () => flushSync(() => useUI.getState().refresh()),
  refreshPlans: () => useUI.getState().refreshPlans(),
  navigate, toast,
});
