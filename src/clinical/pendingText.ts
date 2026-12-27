import type { MissingInfo } from '../types';

type Fields = Pick<MissingInfo, 'item' | 'insufficiency' | 'decisionImpact'>;
type Line = Fields & { id?: string };
const indent = '\u3000';
// 仅去掉行首的列表标记。小数、日期和正文中的数字保持原样。
const marker = /^[ \t　]*(?:[0-9０-９]+(?:[、)）]|[.．](?![0-9０-９]))|[(（][0-9０-９]+[)）])[ \t]*/u;
const number = (index: number) => (index + 1) + '、';

// 一项只有一处正文。已有的多行说明用缩进接在同一项后，保留原文和原始字段。
export function pendingLine(row: Fields, index: number) {
  const continuation = (text: string) => text.replaceAll('\n', '\n' + indent + indent);
  return number(index) + continuation(row.item)
    + (row.insufficiency ? '\n' + indent + '资料不足：' + continuation(row.insufficiency) : '')
    + (row.decisionImpact ? '\n' + indent + '决策影响：' + continuation(row.decisionImpact) : '');
}

export function pendingText(rows: Fields[]) {
  return rows.map(pendingLine).join('\n');
}

// 显示序号与引用无关。先认出原文未变的行（包括移动、插入和删行后的行），
// 再在原位置承接改名。新增行交给记录层分配从未使用过的 M 编号。
function identify(rows: Line[], previous: MissingInfo[]) {
  const unused = new Set(previous);
  function assign(row: Line, match?: MissingInfo) {
    if (!match) return;
    row.id = match.id;
    unused.delete(match);
  }
  const same = (a: Fields, b: Fields) => a.item === b.item &&
    a.insufficiency === b.insufficiency && a.decisionImpact === b.decisionImpact;
  // 相同文本可以被不同方案引用，编辑其中一条时先锁定未动的同位置行。
  rows.forEach((row, i) => {
    if (previous[i] && same(row, previous[i])) assign(row, previous[i]);
  });
  for (const row of rows) {
    if (!row.id) assign(row, previous.find(old => unused.has(old) && same(row, old)));
  }
  for (const row of rows) {
    if (!row.id && row.item) assign(row, previous.find(old => unused.has(old) && old.item === row.item));
  }
  rows.forEach((row, i) => {
    if (!row.id && unused.has(previous[i])) assign(row, previous[i]);
  });
  return [...unused];
}

// 原生退格可能仅删除序号的顿号。把序号作为一个整体处理，防止数字混入正文。
export function deleteMarker(before: string, text: string, caret: number) {
  if (before.length !== text.length + 1 || before.slice(0, caret) + before.slice(caret + 1) !== text) return;
  const start = before.lastIndexOf('\n', caret) + 1;
  const prefix = /^\d+、/.exec(before.slice(start))?.[0];
  if (!prefix || caret >= start + prefix.length) return;
  if (start === 0) {
    if (before === prefix) return { text: '', caret: 0 };
    if (before[prefix.length] === '\n') return { text: before.slice(prefix.length + 1), caret: 0 };
    return { text: before, caret: prefix.length };
  }
  return { text: before.slice(0, start - 1) + before.slice(start + prefix.length), caret: start - 1 };
}

export function editPending(text: string, caret: number, previous: MissingInfo[]) {
  const lines: string[] = [];
  const points: Line[] = [];
  let offset = 0, position = caret;
  let field: keyof Fields = 'item';
  for (const raw of text.split('\n')) {
    const point = points.at(-1);
    if (point && /^　(?:　|资料不足：|决策影响：)/.test(raw)) {
      const detail = raw.slice(indent.length);
      if (detail.startsWith('资料不足：') && !point.insufficiency) {
        field = 'insufficiency';
        point[field] = detail.slice('资料不足：'.length);
      } else if (detail.startsWith('决策影响：') && !point.decisionImpact) {
        field = 'decisionImpact';
        point[field] = detail.slice('决策影响：'.length);
      } else {
        point[field] += '\n' + detail.replace(/^　/, '');
      }
      lines.push(raw);
    } else {
      field = 'item';
      const prefix = number(points.length);
      const numbered = raw.startsWith(prefix);
      let item = numbered ? raw.slice(prefix.length) : raw.replace(marker, '');
      // 在自动序号后粘贴手工编号的条目，也只保留一层编号。
      if (numbered && /^(?:\d+、|\d+[.．] +|[（(]\d+[)）])/.test(item) &&
        !previous.some(old => old.item.split('\n', 1)[0] === item)) item = item.replace(marker, '');
      const line = text ? prefix + item : '';
      lines.push(line);
      if (caret >= offset) {
        const nextStart = position - (caret - offset);
        position += line.length - raw.length;
        if (text && caret <= offset + raw.length) position = Math.max(position, nextStart + prefix.length);
      }
      points.push({ item, insufficiency: '', decisionImpact: '' });
    }
    offset += raw.length + 1;
  }
  // 刚按回车的空行可继续输入，不占用编号或生成空草稿。
  const rows = points.filter(r => r.item.trim() || r.insufficiency.trim() || r.decisionImpact.trim());
  const removed = identify(rows, previous);
  return { text: lines.join('\n'), caret: Math.max(0, position), rows, removed };
}
