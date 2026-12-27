import { afterEach, expect, test, vi } from 'vitest';
import { SharedDraft } from '../src/autosave';

function setup() {
  vi.useFakeTimers();
  let value = 0;
  const draft = new SharedDraft('case91', { revision: 4, materialHash: 'abc', updatedAt: null }, () => JSON.stringify({ value }));
  const requests: RequestInit[] = [];
  const send = vi.fn((_url: string, init: RequestInit): Promise<Response> => {
    requests.push(init);
    return Promise.resolve(ack(init));
  });
  vi.stubGlobal('fetch', send);
  return { draft, requests, send, edit(n: number) { value = n; draft.changed(); } };
}

function ack(init: RequestInit) {
  const { case_id, request_id, material_hash, base_revision } = JSON.parse(init.body as string);
  return Response.json({ case_id, request_id, material_hash, revision: base_revision + 1, updated_at: new Date().toISOString() });
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('debounces continuous typing, skips unchanged data and stops at the maximum delay', async () => {
  const { draft, requests, edit } = setup();
  edit(1);
  edit(0);
  await vi.advanceTimersByTimeAsync(3000);
  expect(requests).toHaveLength(0);
  for (let i = 1; i <= 6; i++) {
    edit(i);
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(requests).toHaveLength(1);
  expect(JSON.parse(requests[0].body as string).draft).toEqual({ value: 6 });
  expect(draft.hasUnsaved()).toBe(false);
  expect(draft.getStatus().phase).toBe('clean');
});

test('an HTTP intranet can identify edits with only getRandomValues', async () => {
  const { draft, requests, edit } = setup();
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  edit(1);
  expect(await draft.flush()).toBe(true);
  edit(2);
  expect(await draft.flush()).toBe(true);
  const ids = requests.map(r => JSON.parse(r.body as string).request_id);
  expect(new Set(ids).size).toBe(2);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('edits made while waiting use the next revision, including an undo to the original', async () => {
  const { draft, edit, send } = setup();
  let finish!: () => void;
  send.mockImplementationOnce((_url, init) => new Promise(resolve => { finish = () => resolve(ack(init)); }));
  edit(1);
  const result = draft.flush();
  edit(2);
  edit(0);
  expect(draft.hasUnsaved()).toBe(true);
  expect(send).toHaveBeenCalledOnce();
  finish();
  expect(await result).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
  const bodies = send.mock.calls.map(([, init]) => JSON.parse(init.body as string));
  expect(bodies.map(b => [b.base_revision, b.draft.value])).toEqual([[4, 1], [5, 0]]);
  expect(bodies[0].request_id).not.toBe(bodies[1].request_id);
  expect(draft.hasUnsaved()).toBe(false);
});

test('unconfirmed replies are retried byte-for-byte before later edits, explicit conflicts stop all writes', async () => {
  const { draft, edit, send } = setup();
  send.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(Response.json({ revision: 5 }));
  edit(1);
  expect(await draft.flush()).toBe(false);
  edit(2);
  await vi.advanceTimersByTimeAsync(4600);
  const bodies = send.mock.calls.map(([, init]) => init.body);
  expect(bodies).toHaveLength(4);
  expect(bodies[0]).toBe(bodies[1]);
  expect(bodies[0]).toBe(bodies[2]);
  expect(JSON.parse(bodies[3] as string).draft.value).toBe(2);
  send.mockResolvedValueOnce(Response.json({ error: 'revision_conflict' }, { status: 409 }));
  edit(3);
  await draft.flush();
  edit(4);
  draft.retry();
  await vi.advanceTimersByTimeAsync(90000);
  expect(send).toHaveBeenCalledTimes(5);
  expect(draft.getStatus().phase).toBe('conflict');
  expect(draft.hasUnsaved()).toBe(true);
});

test('checking another session does not fetch clinical content or overwrite local content', async () => {
  const { draft, edit, send } = setup();
  send.mockResolvedValueOnce(new Response(null, { headers: { 'X-Annotation-Revision': '5', 'X-Annotation-Material': 'abc' } }));
  await draft.checkRevision();
  expect(send.mock.calls[0][1].method).toBe('HEAD');
  expect(draft.getStatus().phase).toBe('conflict');
  expect(draft.hasUnsaved()).toBe(false);
  edit(1);
  expect(draft.hasUnsaved()).toBe(true);
  expect(await draft.flush()).toBe(false);
  expect(send).toHaveBeenCalledOnce();
});
