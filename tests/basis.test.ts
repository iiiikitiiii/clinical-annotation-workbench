import { expect, it } from 'vitest';
import { addReferences, basisEntries, changeType, changeSource, manualMode, referenceNote, removeBasis } from '../src/references/basis';
import type { WithBasis } from '../src/types';
import { citedReference } from '../src/references/citations';

it('外部文献必须匹配资料类型及全名，旧版本不加入预置目录，病历文字不生成外链', () => {
  const preset = [{ type: 'guideline', name: '中国临床肿瘤学会（CSCO）乳腺癌诊疗指南 2026', url: 'https://example.invalid/current' }];
  const source = { type: 'guideline', name: 'CSCO 乳腺癌诊疗指南（2024 年版，英文版）', location: '表 6' };
  expect(citedReference(source, preset)?.url).toBe('https://tbcr.amegroups.org/article/view/88697/html');
  expect(citedReference({ ...source, name: preset[0].name }, preset)).toBe(preset[0]);
  expect(citedReference({ ...source, type: 'other' }, preset)).toBeUndefined();
  expect(citedReference({ ...source, name: '本例出院记录 SRC-03' }, preset)).toBeUndefined();
  expect(citedReference({ ...source, name: 'https://example.invalid/report' }, preset)).toBeUndefined();
  expect(preset).toHaveLength(1);
});

const refs = ['合成指南甲', '合成指南乙'].map(name => ({ name, url: 'https://example.invalid/', type: 'guideline' }));

it('多选按类型和名称去重，移除第一条时保留下一条自己的章节和类型草稿', () => {
  const item: WithBasis = { id: 'J001' };
  addReferences(item, [refs[1], refs[0], refs[1], { ...refs[0], type: 'standard' }]);
  const entries = basisEntries(item);
  expect(entries.map(e => e.basis)).toEqual([
    { type: 'guideline', name: refs[1].name, location: '' },
    { type: 'guideline', name: refs[0].name, location: '' },
    { type: 'standard', name: refs[0].name, location: '' },
  ]);
  entries[1].basis!.location = '第二章';
  changeType(entries[1], 'trial');
  entries[1].basis!.name = '合成试验';
  removeBasis(item, 0);
  expect(item.basis?.name).toBe('合成试验');
  changeType(item, 'guideline');
  expect(item.basis).toEqual({ type: 'guideline', name: refs[0].name, location: '第二章' });
  removeBasis(item, 1);
  expect(item.additionalBases).toBeUndefined();
});

it('资料晚于评估时间的提示取自实际出版年，不从版次推断', () => {
  const ref = { ...refs[0], name: '合成指南（2027年版）' };
  expect(referenceNote(ref, '2025-12-01')).toBe('');
  expect(referenceNote({ ...ref, publicationYear: 2026 }, '2025-12-01')).toBe('晚于本例评估时间');
  expect(referenceNote({ ...ref, publicationYear: 2026 }, '2026-12-25')).toBe('');
  expect(referenceNote({ ...ref, publicationYear: 2026 }, '')).toBe('');
});

it('手动输入和预置资料分别保留章节与级别', () => {
  const item: WithBasis = { id: 'J001' };
  changeType(item, 'guideline');
  const basis = item.basis!;
  changeSource(basis, refs, refs[0].name);
  basis.location = '第一章';
  basis.level = '示例';
  changeSource(basis, refs, '');
  expect(manualMode(basis, refs)).toBe(true);
  basis.name = '自填';
  basis.location = '第二节';
  changeSource(basis, refs, refs[0].name);
  expect(basis).toEqual({ name: refs[0].name, location: '第一章', type: 'guideline', level: '示例' });
  changeSource(basis, refs, refs[1].name);
  expect(basis.location).toBe('');
  expect(basis.level).toBeUndefined();
  changeSource(basis, refs, '');
  expect(basis).toEqual({ type: 'guideline', name: '自填', location: '第二节' });
});

it('不同类型之间不串用出处，移除后可切回已有草稿', () => {
  const item: WithBasis = { id: 'M001' };
  changeType(item, 'guideline');
  changeSource(item.basis!, refs, refs[0].name);
  changeType(item, 'trial');
  expect(item.basis?.name).toBe('');
  changeType(item, '');
  expect(item.basis?.type).toBe('');
  changeType(item, 'guideline');
  expect(item.basis?.name).toBe(refs[0].name);
});
