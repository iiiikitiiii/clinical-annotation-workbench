import { useSyncExternalStore } from 'react';
import { SharedDraft } from './autosave';
import { data, editor } from './engine';
import { useUI, toast } from './store';

export const sharedDraft = data.online ? new SharedDraft(data.id, data.online, editor.captureDraft) : null;

// 入口只初始化一次。等待原生事件和 React 事件都完成后再取值，避免漏掉
// 通过键盘、拖放、弹窗确认或事件委托触发的编辑。
if (sharedDraft) {
  const draft = sharedDraft;
  let timer: number | undefined;
  const schedule = () => {
    if (timer !== undefined) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      draft.changed();
    }, 0);
  };
  for (const event of ['input', 'change', 'click', 'drop', 'pointerup', 'keydown', 'focusout', 'submit', 'compositionend']) {
    document.addEventListener(event, schedule, true);
  }
  useUI.subscribe((s, prev) => {
    if (s.revision !== prev.revision || s.factVersion !== prev.factVersion || s.planVersion !== prev.planVersion) schedule();
  });
  const check = () => {
    if (!document.hidden) void draft.checkRevision();
  };
  const flush = () => { if (draft.hasUnsaved()) void draft.flush(true); };
  document.addEventListener('visibilitychange', () => document.hidden ? flush() : check());
  window.addEventListener('pagehide', flush);
  window.addEventListener('pageshow', event => { if (event.persisted) check(); });
  window.addEventListener('beforeunload', event => {
    if (!draft.hasUnsaved()) return;
    flush();
    event.preventDefault();
    event.returnValue = '';
  });
  window.addEventListener('online', () => {
    if (draft.getStatus().phase === 'retrying') void draft.flush();
    else check();
  });
  window.setInterval(check, 30000);
}

function displayTime(when: string) {
  return new Date(when).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function DraftStatus({ draft }: { draft: SharedDraft }) {
  const { phase, updatedAt } = useSyncExternalStore(draft.subscribe, draft.getStatus);
  const label = {
    clean: updatedAt ? '已保存 ' + displayTime(updatedAt) : '自动保存已开启',
    pending: '待保存', saving: '正在保存…', retrying: '等待网络确认', error: '保存失败', conflict: '版本冲突',
  }[phase];
  return <span role="status" aria-live="polite" className={'visit-note draft-status ' + phase}
    title="本病例共用一份服务器草稿。自动保存不会替你确认事实或提交分支。">共享草稿 · {label}</span>;
}

export function DraftNotice({ draft }: { draft: SharedDraft }) {
  const { phase, message } = useSyncExternalStore(draft.subscribe, draft.getStatus);
  if (phase !== 'error' && phase !== 'conflict' && phase !== 'retrying') return null;
  return <section className="draft-notice" aria-label="共享草稿提示">
    <span role="alert">{message}本页内容仍保留，请勿直接关闭。</span>
    <button className="ui-btn" onClick={() => {
      try { draft.backup(); } catch { toast('备份下载失败，请保留此页面。'); }
    }}>下载本页草稿</button>
    {phase === 'conflict'
      ? <button className="ui-btn" onClick={() => draft.reload()}>载入服务器最新版</button>
      : <button className="ui-btn" onClick={draft.retry}>重试保存</button>}
  </section>;
}
