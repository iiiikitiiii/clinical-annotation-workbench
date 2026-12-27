import type { Draft, Fact, FactField, Report, Review, ReviewStatus } from '../types';

export const PAGE_SIZE = 5;
export const standardTypes = ['人口学', '症状', '既往史', '影像', '病理', '手术', '治疗', '分子/IHC', '分子检测', '体能状态', '实验室', '评估'];
export const statusLabels = { confirmed: '已确认', not_done: '未做/缺失', pending_result: '结果待回' };
export const actionLabels = { pending: '待校验', confirmed: '已确认', corrected: '已修正', rejected: '已删除' };

export function pageFor(facts: Fact[], id: string) {
  const index = Math.max(0, facts.findIndex(f => f.id === id));
  const page = Math.floor(index / PAGE_SIZE);
  const start = page * PAGE_SIZE;
  return { page, pageCount: Math.ceil(facts.length / PAGE_SIZE), rows: facts.slice(start, start + PAGE_SIZE) };
}

export function pageTarget(facts: Fact[], page: number) {
  if (page < 0) return;
  const rows = facts.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  return (rows.find(f => f.action === 'pending') ?? rows[0])?.id;
}

// 只修改可校验字段，预抽数据中的 report_usage 保留供导出使用。
export function updateDraft<K extends FactField>(review: Review, fact: Fact, field: K, value: Fact[K]) {
  const draft: Draft = { ...review.drafts.get(fact.id) };
  if (value === (fact[field] ?? '')) delete draft[field];
  else Object.assign(draft, { [field]: value });
  if (Object.keys(draft).length) review.drafts.set(fact.id, draft);
  else review.drafts.delete(fact.id);
}

export function resetNew(review: Review) {
  review.newId = null;
  review.reportId = '';
  review.section = null;
}

export function createFact(facts: Fact[], review: Review) {
  if (review.newId) return review.newId;
  const n = 1 + Math.max(0, ...facts.map(f => Number(f.id.slice(1)) || 0));
  const id = 'F' + String(n).padStart(3, '0');
  facts.push({ id, type: '待补充', text: '', status: 'confirmed', verbatim: '', src: '标注员补充', action: 'pending' });
  review.newId = id;
  return id;
}

export function toggleDeletion(fact: Fact, review: Review, previous: Map<string, ReviewStatus>) {
  if (review.drafts.has(fact.id) || fact.id === review.newId) return;
  if (fact.action === 'rejected') {
    fact.action = previous.get(fact.id) ?? 'pending';
    previous.delete(fact.id);
  } else {
    previous.set(fact.id, fact.action);
    fact.action = 'rejected';
  }
}

// 校验整页后统一写入，补录未填完时，其他行的确认状态和草稿都保持不动。
export function commitRows(rows: Fact[], review: Review, reports: Report[], confirm: boolean) {
  const blank = rows.find(f => f.id === review.newId && !(review.drafts.get(f.id)?.text ?? f.text).trim());
  if (blank) return blank.id;
  for (const f of rows) {
    if (f.action === 'rejected') continue;
    const draft = review.drafts.get(f.id) ?? {};
    Object.assign(f, draft);
    review.drafts.delete(f.id);
    if (f.id === review.newId) {
      const report = reports.find(r => r.id === review.reportId);
      if (report) {
        f.reportId = report.id;
        f.reportTitle = report.label;
        if (review.section !== null) f.reportSection = review.section;
      }
      resetNew(review);
    }
    if (Object.keys(draft).length) f.action = f.src === '标注员补充' ? 'confirmed' : 'corrected';
    if (confirm && f.action === 'pending') f.action = 'confirmed';
  }
}
