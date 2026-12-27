import { describe, expect, it } from 'vitest';
import { deleteMarker, editPending, pendingText } from '../src/clinical/pendingText';
import type { MissingInfo } from '../src/types';

const record = (id: string, item: string): MissingInfo => ({ id, item, insufficiency: '', decisionImpact: '' });
const read = (value: string, rows: MissingInfo[] = []) => editPending(value, value.length, rows);
const original = [record('M007', '核对检验'), record('M011', '补充病史')];

describe('待补充事项单框录入', () => {
  it('逐行编号，支持粘贴不同序号且不截断日期、小数、正文中的数字', () => {
    const value = '1.5 cm 记录\n2. 2026.12.20 的报告\n（3）核对用药 12 次\n4、补充病史\n5) 用量 0.5 mg';
    const result = read(value);
    expect(result.text).toBe('1、1.5 cm 记录\n2、2026.12.20 的报告\n3、核对用药 12 次\n4、补充病史\n5、用量 0.5 mg');
    expect(result.caret).toBe(result.text.length);
    expect(result.rows.map(r => r.item)).toEqual(['1.5 cm 记录', '2026.12.20 的报告', '核对用药 12 次', '补充病史', '用量 0.5 mg']);
    expect(read('1、1. 甲\n2、2、乙').text).toBe('1、甲\n2、乙');
  });

  it('空白或仅序号不占编号，续号后光标仍在新行，删除序号不会添加数字', () => {
    for (const value of ['', ' ', '1、', '1、\n2、', ' 1. \n 2. ']) expect(read(value).rows).toEqual([]);
    const next = read('1、记录\n');
    expect(next).toMatchObject({ text: '1、记录\n2、', caret: 7 });
    expect(next.rows).toHaveLength(1);
    expect(deleteMarker(next.text, '1、记录\n2', 6)).toEqual({ text: '1、记录', caret: 4 });
    expect(deleteMarker('1、', '1', 1)).toEqual({ text: '', caret: 0 });
    expect(deleteMarker('1、记录', '1记录', 1)).toEqual({ text: '1、记录', caret: 2 });
    expect(deleteMarker('1、记录\n2、详情', '1、记录2、详情', 4)).toEqual({ text: '1、记录详情', caret: 4 });
    expect(deleteMarker('1、记录', '1、记', 3)).toBeUndefined();
    expect(editPending('1、甲\n\n2、乙', 4, []).caret).toBe(6);
  });

  it('插入、换序、改名和删除时不按当前序号重分配 M 编号', () => {
    const inserted = read('新项目\n1、核对检验\n2、补充病史', original);
    expect(inserted.rows.map(r => r.id)).toEqual([undefined, 'M007', 'M011']);
    expect(inserted.removed).toEqual([]);
    expect(read('补充病史\n核对检验', original).rows.map(r => r.id)).toEqual(['M011', 'M007']);
    expect(read('核对检验\n修改后的项目', original).rows.map(r => r.id)).toEqual(['M007', 'M011']);
    expect(read('补充病史', original).removed).toEqual([original[0]]);
    expect(read('补充病史\n补充病史', original).rows.map(r => r.id)).toEqual(['M007', 'M011']);
    expect(read('核对检验\n核对检验', original).rows.map(r => r.id)).toEqual(['M007', 'M011']);
  });

  it('已有原文和说明含换行、数字前缀时，添加新事项不改变已有内容', () => {
    const before = [
      { ...original[0], item: '1、原始标题\n含说明', insufficiency: '甲\n乙\nF001、F002', decisionImpact: '影响方案\n进一步核实' },
      { ...original[1], item: ' 前置空格' },
    ];
    const text = pendingText(before);
    const result = read(text + '\n新项目', before);
    expect(result.rows.slice(0, 2)).toEqual(before);
    expect(result.rows.at(-1)).toEqual({ item: '新项目', insufficiency: '', decisionImpact: '' });
    expect(result.text).toBe(text + '\n3、新项目');
    expect(read(text.replace('进一步核实', '确认结果'), before).rows[0]).toEqual({ ...before[0], decisionImpact: '影响方案\n确认结果' });
  });
});
