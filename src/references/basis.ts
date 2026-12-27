import type { Basis, BasisEntry, Reference, WithBasis } from '../types';

// 用对象标识保留本会话的输入，不把编辑器的打开状态或未使用的资料写入导出。
const drafts = new WeakMap<Basis, Map<string, Omit<Basis, 'type'>>>();
const manual = new WeakSet<Basis>();

export function manualMode(basis: Basis, choices: Reference[]) {
  return manual.has(basis) || (!choices.some(r => r.name === basis.name) && Boolean(basis.name || basis.location));
}

export function changeType(item: BasisEntry, type: string) {
  if (item.basis?.type === type) return;
  item.basisDrafts ??= {};
  if (item.basis?.type) item.basisDrafts[item.basis.type] = item.basis;
  item.basis = item.basisDrafts[type] ?? { type, name: '', location: '' };
}

// 第一条依据存入 basis。每个位置独立保留切换类型时的输入。
export function basisEntries(item: WithBasis): BasisEntry[] {
  return [item, ...item.additionalBases ?? []];
}

export function addReferences(item: WithBasis, references: Reference[]) {
  const entries = basisEntries(item);
  for (const { type, name } of references) {
    if (entries.some(e => e.basis?.type === type && e.basis.name === name)) continue;
    const empty = entries.find(e => !e.basis?.type);
    const basis = { type, name, location: '' };
    if (empty) empty.basis = basis;
    else {
      const entry = { basis };
      (item.additionalBases ??= []).push(entry);
      entries.push(entry);
    }
  }
}

export function removeBasis(item: WithBasis, position: number) {
  if (position === 0) {
    const next = item.additionalBases?.shift();
    if (!next) {
      changeType(item, '');
      return;
    }
    item.basis = next.basis;
    item.basisDrafts = next.basisDrafts;
  } else {
    item.additionalBases?.splice(position - 1, 1);
  }
  if (!item.additionalBases?.length) delete item.additionalBases;
}

// 版次可能领先于实际出版年份。只在已知出版年晚于评估年时标记时间差。
export function referenceNote(ref: Reference, visitDate: string) {
  if (visitDate && ref.publicationYear && ref.publicationYear > Number(visitDate.slice(0, 4))) return '晚于本例评估时间';
  return '';
}

export function changeSource(basis: Basis, choices: Reference[], name: string) {
  if (name && !choices.some(r => r.name === name)) return;
  const byName = drafts.get(basis) ?? new Map<string, Omit<Basis, 'type'>>();
  const previous = manualMode(basis, choices) ? '' : basis.name;
  byName.set(previous, { name: basis.name, location: basis.location, level: basis.level });
  drafts.set(basis, byName);
  if (name) manual.delete(basis);
  else manual.add(basis);
  const saved = byName.get(name);
  basis.name = saved?.name ?? name;
  basis.location = saved?.location ?? '';
  if (saved?.level !== undefined) basis.level = saved.level;
  else delete basis.level;
}
