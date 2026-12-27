// 同一时刻只发送一个版本。收到明确回执前保留完整请求，断网或回执
// 无法解析时先用同一 request_id 核实结果，再发送之后输入的内容。
interface Version {
  revision: number;
  materialHash: string;
  updatedAt: string | null;
}
type Phase = 'clean' | 'pending' | 'saving' | 'retrying' | 'error' | 'conflict';
interface SaveStatus {
  phase: Phase;
  updatedAt: string | null;
  message: string;
}
interface Attempt {
  snapshot: string;
  body: string;
  id: string;
}

const headers = { 'X-Annotation-Draft': '1' };
const changedElsewhere = '另一位标注者或其他窗口已保存更新，自动保存已暂停。';
const changedMaterial = '病例资料版本已变化，自动保存已暂停。请联系管理员核对。';
const retryLimit = 3;

// 内网 IP 的 HTTP 页面可使用 getRandomValues。按 UUID v4 设置版本与变体，
// 保持与服务端相同的请求格式，重试仍复用原请求的编号和正文。
function requestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export class SharedDraft {
  private readonly url: string;
  private readonly listeners = new Set<() => void>();
  private readonly version: Version;
  private status: SaveStatus;
  private saved: string;
  private observed: string;
  private current: Attempt | null = null;
  private flight: Promise<boolean> | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private since = 0;
  private retries = 0;
  private checking = false;
  private leaving = false;

  constructor(private readonly id: string, version: Version, private readonly capture: () => string) {
    this.url = './api/annotation-drafts/' + id;
    this.version = { ...version };
    this.saved = this.observed = capture();
    this.status = { phase: 'clean', message: '', updatedAt: version.updatedAt };
  }

  getStatus = () => this.status;
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => { this.listeners.delete(callback); };
  };

  private show(phase: Phase, message = '') {
    if (this.status.phase === phase && this.status.message === message &&
        this.version.updatedAt === this.status.updatedAt) return;
    this.status = { phase, message, updatedAt: this.version.updatedAt };
    this.listeners.forEach(notify => notify());
  }

  private blocked() {
    return this.status.phase === 'error' || this.status.phase === 'conflict';
  }

  private read() {
    try { return this.capture(); }
    catch {
      this.show('error', '无法读取当前标注，请检查后重试。');
      return null;
    }
  }

  // React 和原生路径控件都可能就地更新对象。按内容去重，搜索、滚动、
  // 展开卡片、打开病例等只读操作不产生新版本。
  changed = () => {
    if (this.leaving || this.blocked() || this.current) return;
    const value = this.read();
    if (value === null || value === this.observed) return;
    this.observed = value;
    clearTimeout(this.timer);
    if (value === this.saved) {
      this.since = 0;
      this.show('clean');
      return;
    }
    this.show('pending');
    this.since ||= Date.now();
    const delay = Math.max(0, Math.min(650, this.since + 3000 - Date.now()));
    this.timer = setTimeout(() => { void this.flush(); }, delay);
  };

  hasUnsaved = () => !this.leaving && (Boolean(this.current) || this.read() !== this.saved);

  async flush(keepalive = false): Promise<boolean> {
    if (this.blocked() || this.leaving) return false;
    if (this.flight) return this.flight;
    clearTimeout(this.timer);
    this.since = 0;
    this.flight = this.send(keepalive);
    try { return await this.flight; }
    finally { this.flight = null; }
  }

  private async send(keepalive: boolean) {
    while (true) {
      const snapshot = this.read();
      if (snapshot === null) return false;
      this.observed = snapshot;
      if (!this.current && snapshot === this.saved) {
        this.show('clean');
        return true;
      }
      if (!this.current) {
        const id = requestId();
        const body = JSON.stringify({ case_id: this.id, material_hash: this.version.materialHash,
          base_revision: this.version.revision, request_id: id, draft: JSON.parse(snapshot) });
        this.current = { id, body, snapshot };
      }
      const attempt = this.current;
      this.show('saving');
      try {
        const response = await fetch(this.url, {
          method: 'PUT', cache: 'no-store', redirect: 'error', credentials: 'same-origin',
          headers: { ...headers, 'Content-Type': 'application/json' }, body: attempt.body,
          keepalive: keepalive && new Blob([attempt.body]).size < 60 * 1024,
          signal: AbortSignal.timeout(12000),
        });
        if (response.status === 409) {
          const reason = await response.json().catch(() => null);
          this.current = null;
          this.show('conflict', reason?.error === 'material_changed' ? changedMaterial : changedElsewhere);
          return false;
        }
        if (response.status >= 400 && response.status < 500) {
          this.current = null;
          const hint = response.status === 413 ? '草稿过大，请先下载备份。' :
            [401, 403].includes(response.status) ? '请检查登录状态后重试。' : '请检查后重试。';
          this.show('error', '服务器未保存本次修改（HTTP ' + response.status + '）。' + hint);
          return false;
        }
        if (response.status !== 200) throw new Error('Unconfirmed save');
        const reply = await response.json();
        if (reply?.case_id !== this.id || reply.request_id !== attempt.id ||
            reply.revision !== this.version.revision + 1 || reply.material_hash !== this.version.materialHash ||
            typeof reply.updated_at !== 'string' || !Number.isFinite(Date.parse(reply.updated_at))) {
          throw new Error('Unconfirmed revision');
        }
        this.version.revision = reply.revision;
        this.version.updatedAt = reply.updated_at;
        this.saved = attempt.snapshot;
        this.current = null;
        this.retries = 0;
        // 请求期间可能又有编辑。重新取值，不能把刚输入的内容误报为已保存。
      } catch {
        if (this.retries < retryLimit) {
          this.show('retrying', '尚未收到保存确认，正在重试。');
          this.timer = setTimeout(() => { void this.flush(); }, 1500 * 2 ** this.retries++);
        } else {
          this.show('error', '未收到服务器确认，请检查网络后重试。');
        }
        return false;
      }
    }
  }

  retry = () => {
    if (this.status.phase === 'conflict') return;
    this.retries = 0;
    this.show('pending');
    void this.flush();
  };

  // 只查询版本号，不取回或替换他人修改。最终冲突判定始终由写入端完成。
  checkRevision = async () => {
    if (this.checking || this.status.phase !== 'clean' || this.leaving) return;
    const base = this.version.revision;
    this.checking = true;
    try {
      const response = await fetch(this.url, {
        method: 'HEAD', headers, cache: 'no-store', credentials: 'same-origin',
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (this.version.revision !== base || this.status.phase !== 'clean' || this.current) return;
      if (response.status === 409 || (response.ok && response.headers.get('X-Annotation-Material') !== this.version.materialHash)) {
        this.show('conflict', changedMaterial);
      } else if (response.ok && response.headers.get('X-Annotation-Revision') !== String(base)) {
        this.show('conflict', changedElsewhere);
      }
    } catch {
      // 查版本失败不等于写入失败。下次显示页面或保存时仍会校验原版本。
    } finally { this.checking = false; }
  };

  backup() {
    const content = JSON.stringify({ case_id: this.id, material_hash: this.version.materialHash,
      base_revision: this.version.revision, draft: JSON.parse(this.capture()) }, null, 2);
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = this.id + '-未合并草稿-' + Date.now() + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  reload() {
    if (this.hasUnsaved() && !confirm('载入最新版会丢弃本页未同步的修改。已下载备份或确定放弃这些修改吗？')) return;
    this.leaving = true;
    location.reload();
  }
}
