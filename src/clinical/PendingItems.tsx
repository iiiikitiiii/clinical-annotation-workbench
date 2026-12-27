import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { editor, state } from '../engine';
import { useUI } from '../store';
import { deleteMarker, editPending, pendingText } from './pendingText';

// 示例只作空框提示，不进入标注正文、自动保存或导出。
const guidance = [
  '每行一项，回车自动编号。',
  '每项都要写清缺什么、现有资料为什么不足、会影响哪项决策。',
  '可填检验检查、用药史、病史等。',
  '',
  '示例',
  '1、缺近期肾功能检查结果，仅有去年报告，难以判断是否需调整剂量。',
  '2、用药史只写“曾化疗”，缺疗程记录，难以判断是否继续原方案。',
  '3、过敏史仅记“药物过敏”，未写药名，无法确定应避用哪些药。',
].join('\n');

interface EntryProps {
  count: number;
  hidden: boolean;
  refresh(): void;
}

export function PendingEntry({ count, hidden, refresh }: EntryProps) {
  const [value, setValue] = useState(() => pendingText(state.missingInformation));
  const composing = useRef(false);
  const open = !state.collapsed.pending;
  function activate() {
    if (useUI.getState().clinicalId !== 'pending') useUI.setState({ clinicalId: 'pending' });
  }
  function change(input: HTMLTextAreaElement) {
    // 拼音输入期间不改写 DOM，否则自动序号会打断中文输入或移动候选词光标。
    if (composing.current) return setValue(input.value);
    const deletion = deleteMarker(value, input.value, input.selectionStart);
    const next = editPending(deletion?.text ?? input.value, deletion?.caret ?? input.selectionStart, state.missingInformation);
    if (next.removed.length) {
      const links = editor.referencedMissingInfo();
      const affected = next.removed.filter(row => links.has(row.id) || row.basis?.type || row.additionalBases?.length);
      if (affected.length && !window.confirm('删除 ' + affected.map(r => r.id).join('、') +
        ' 将同时移除相关方案引用、分支或依据。确定删除吗？')) {
        setValue(pendingText(state.missingInformation));
        return;
      }
    }
    editor.replaceMissingInfo(next.rows);
    const renumbered = input.value !== next.text;
    flushSync(() => {
      setValue(next.text);
      refresh();
    });
    if (renumbered) input.setSelectionRange(next.caret, next.caret);
  }

  return <details className={'card review-card missing-info-card' + (hidden ? ' ui-hidden' : '')}
    id="card-pending" data-id="pending" open={open} onFocusCapture={activate} onPointerDownCapture={activate}
    onToggle={e => {
      if (e.currentTarget.open === open) return;
      state.collapsed.pending = !e.currentTarget.open;
      refresh();
    }}>
    <summary className="hd">
      <span className="fold-btn" aria-hidden="true" />
      {count ? <span className="done-badge">✓ 已填写</span> : <span className="optional-badge">选填</span>}
      <span className="ttl" id="pending-title">待补充事项</span>
      <span className="fsub">{count ? '共 ' + count + ' 项' : '可留空'}</span>
    </summary>
    <div className="pending-fields">
      <textarea id="pending-items" className="ta" rows={8} aria-labelledby="pending-title" aria-describedby="pending-hint"
        placeholder={guidance}
        value={value}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={e => { composing.current = false; change(e.currentTarget); }}
        onChange={e => change(e.currentTarget)}
        onBlur={() => setValue(pendingText(state.missingInformation))} />
      <div className="hint" id="pending-hint" hidden={!value}>每项都要写清缺失项、资料不足的原因和受影响的决策。</div>
    </div>
  </details>;
}
