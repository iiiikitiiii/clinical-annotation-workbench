import { describe, expect, it } from 'vitest';
import { commitRows, createFact, pageFor, pageTarget, toggleDeletion, updateDraft } from '../src/facts/review';
import type { Fact, Review, ReviewStatus } from '../src/types';

function fixture(count = 12) {
  const facts = Array.from({ length: count }, (_, i): Fact => ({
    id: 'F' + String(i + 1).padStart(3, '0'), text: '测试 ' + i, verbatim: '', type: '病理',
    src: '合成数据', action: 'pending', status: 'confirmed', report_usage: 'analysis_only',
  }));
  const review: Review = { drafts: new Map(), newId: null, reportId: '', section: null };
  return { facts, review };
}

describe('事实校验', () => {
  it('按五条分页，下一页优先定位仍待核验的事实', () => {
    const { facts } = fixture();
    facts[5].action = 'confirmed';
    expect(pageTarget(facts, 1)).toBe('F007');
    expect(pageFor(facts, 'F007').rows.map(f => f.id)).toEqual(['F006', 'F007', 'F008', 'F009', 'F010']);
    expect(pageFor(facts, 'F012').rows).toHaveLength(2);
    expect(pageTarget(facts, -1)).toBeUndefined();
    expect(pageTarget(facts, 3)).toBeUndefined();
  });

  it('改陈述进入草稿，还原原值时移除草稿，校验不改预抽用途', () => {
    const { facts: [first], review } = fixture();
    updateDraft(review, first, 'text', '修改');
    expect(first.text).toBe('测试 0');
    expect(review.drafts.get(first.id)?.text).toBe('修改');
    updateDraft(review, first, 'text', first.text);
    expect(review.drafts.size).toBe(0);
    updateDraft(review, first, 'status', 'pending_result');
    commitRows([first], review, [], true);
    expect(first).toMatchObject({ status: 'pending_result', action: 'corrected', report_usage: 'analysis_only' });
  });

  it('整页校验不确认已删除项，也不处理下一页草稿', () => {
    const { facts, review } = fixture();
    const before = new Map<string, ReviewStatus>();
    toggleDeletion(facts[1], review, before);
    updateDraft(review, facts[0], 'text', '修改');
    updateDraft(review, facts[5], 'text', '保留');
    commitRows(facts.slice(0, 5), review, [], true);
    expect(facts.slice(0, 6).map(f => f.action)).toEqual(['corrected', 'rejected', 'confirmed', 'confirmed', 'confirmed', 'pending']);
    expect(review.drafts.size).toBe(1);
    expect(review.drafts.get(facts[5].id)?.text).toBe('保留');
    toggleDeletion(facts[1], review, before);
    expect(facts[1].action).toBe('pending');
    toggleDeletion(facts[0], review, before);
    toggleDeletion(facts[0], review, before);
    expect(facts[0].action).toBe('corrected');
  });

  it('空白补录阻止整页提交，补齐后保留真实的来源及第零节', () => {
    const { facts, review } = fixture(2);
    updateDraft(review, facts[0], 'text', '修改');
    const id = createFact(facts, review);
    expect(createFact(facts, review)).toBe(id);
    const reports = [{ id: 'S1', title: '合成', label: '测试来源', date: '', html: '<p>示例</p>' }];
    review.reportId = reports[0].id;
    review.section = 0;
    expect(commitRows(facts, review, reports, true)).toBe(id);
    expect(facts[0].text).toBe('测试 0');
    expect(facts[1].action).toBe('pending');
    updateDraft(review, facts[2], 'text', '合成补录');
    commitRows(facts, review, reports, true);
    expect(facts[2]).toMatchObject({ reportId: 'S1', reportTitle: '测试来源', reportSection: 0, action: 'confirmed' });
    expect(review).toEqual({ newId: null, drafts: new Map(), reportId: '', section: null });
  });
});
