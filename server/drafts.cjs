'use strict';

// A single writer per data directory. The public site uses a Unix socket
// behind authenticated HTTPS. The isolated LAN host reuses the same handler.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createHash, randomUUID } = require('node:crypto');

const LIMIT = 1024 * 1024;
const PREFIX = '/api/annotation-drafts/';
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const ID = /^[A-Za-z0-9_-]{1,96}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const keys = (value, fields) => object(value) && Object.keys(value).length === fields.length &&
  fields.every(field => Object.hasOwn(value, field));

function fail(status, code) {
  throw Object.assign(new Error(code), { status });
}

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

// The path editor uses stable IDs in event handlers. Never accept
// free text as an identifier, or a report body in a shared draft.
const idFields = new Set(['id', 'pid', 'sid', 'mid', 'oid', 'rid', 'outcome_id', 'missing_id', 'planId',
  'stage_id', 'node_id', 'edge_id', 'planEdgeId',
  'from', 'to', 'entry', 'reportId', 'newId', 'pathwayId', 'autoPathId', 'editingBranchNode']);
const idLists = new Set(['plan_ids', 'planIds', 'extraPlans', 'basedOn', 'factIds', 'planRefs']);
const forbidden = new Set(['__proto__', 'constructor', 'prototype', 'reports', 'html', 'machineReport', 'catalog']);
function safeFields(value, judgments, depth = 0) {
  if (depth > 40) return false;
  if (value === null || typeof value !== 'object') return true;
  return Object.entries(value).every(([key, item]) => {
    if (forbidden.has(key)) return false;
    if (idFields.has(key) && item !== '' && item !== null && !(typeof item === 'string' && ID.test(item))) return false;
    if (idLists.has(key) && !(Array.isArray(item) && item.every(v => typeof v === 'string' && ID.test(v)))) return false;
    // Tasks, plans, branch drafts and per-use overrides share the same judgment namespace.
    if (key === 'basedOn' && (new Set(item).size !== item.length || item.some(id => !judgments.has(id)))) return false;
    if (key === 'stage' && typeof item === 'string' && item && !ID.test(item)) return false;
    if (key === 'plans' && Array.isArray(item) && item.some(v => typeof v === 'string' && !ID.test(v))) return false;
    return safeFields(item, judgments, depth + 1);
  });
}

function rows(items) {
  return Array.isArray(items) && items.every(item => object(item) && typeof item.id === 'string' && ID.test(item.id)) &&
    new Set(items.map(item => item.id)).size === items.length;
}
function pairs(items) {
  return Array.isArray(items) && items.every(pair => Array.isArray(pair) && pair.length === 2 &&
    typeof pair[0] === 'string' && ID.test(pair[0]));
}
const connectionTypes = new Set(['条件分支', '序贯', '返回复评']);
function validConnection(edge) {
  return object(edge) && connectionTypes.has(edge.type) && !Object.hasOwn(edge, 'r');
}
function validNode(node) {
  return object(node) && typeof node.id === 'string' && ID.test(node.id) &&
    typeof node.stage === 'string' && (!node.stage || ID.test(node.stage)) && !Object.hasOwn(node, 'rel') &&
    node.type !== '方案组' && Array.isArray(node.edges) && node.edges.every(validConnection);
}
// A draft always has three immutable clinical roles. User-created judgments
// can be reordered and deleted without reissuing their reference numbers.
const fixedCategories = ['目前诊断', '前序治疗', '下一治疗阶段'];
const customCategories = new Set(['', '诊断、分期、分型', '病灶评估', '治疗阶段', '疗效评估', '耐受性评估',
  '可切除性评估', '治疗决策', '预后', '其他']);
const diagnosisFields = { stage: ['type', 't', 'n', 'm', 'group'], subtype: ['site', 'molecular', 'pathology'] };
function validClinicalSelection(cancer, selected) {
  if (!object(selected)) return false;
  // Acknowledged values need one field list per row so the UI can reproduce the diagnosis exactly.
  if (selected.included !== undefined && (!object(selected.included) || !object(selected.annotated))) return false;
  return Object.entries(diagnosisFields).every(([part, fields]) => {
    const values = selected[part];
    if (!Array.isArray(values) || !values.length || !values.every(row =>
      keys(row, fields) && fields.every(k => typeof row[k] === 'string') &&
      !(cancer === '乳腺癌' && row.pathology === '浸润性导管癌'))) return false;
    if (selected.annotated === undefined) return true;
    const marked = selected.annotated?.[part];
    return Array.isArray(marked) && marked.length === values.length &&
      marked.every(row => Array.isArray(row) && row.every(k => fields.includes(k)));
  });
}
function validJudgments(items, counters) {
  if (!rows(items) || items.length < fixedCategories.length) return false;
  const gaps = new Map(counters.gaps);
  if (gaps.size !== counters.gaps.length) return false;
  return items.every((j, index) => {
    const number = Number(j.id.slice(1));
    if (!integer(number) || j.id !== 'J' + String(number).padStart(3, '0') || number > counters.judgment ||
        typeof j.text !== 'string' || !Array.isArray(j.facts) || !rows(j.gaps)) return false;
    if (index < fixedCategories.length) {
      if (number !== index + 1 || j.fixed !== true || j.category !== fixedCategories[index]) return false;
    } else if (number <= fixedCategories.length || Object.hasOwn(j, 'fixed') || !customCategories.has(j.category)) return false;
    if (!j.gaps.every(g => g.id.startsWith(j.id + '-G') && /^J\d+-G[1-9]\d*$/.test(g.id) &&
      Number(g.id.split('-G')[1]) <= gaps.get(j.id))) return false;
    return j.clinicalByCancer === undefined || (object(j.clinicalByCancer) &&
      Object.entries(j.clinicalByCancer).every(([cancer, selection]) => validClinicalSelection(cancer, selection)));
  });
}
const missingFields = new Set(['id', 'item', 'insufficiency', 'decisionImpact', 'basis', 'basisDrafts', 'additionalBases']);
function validMissing(items, seq) {
  return rows(items) && items.every(m => /^M\d{3,}$/.test(m.id) && Number(m.id.slice(1)) > 0 &&
    Number(m.id.slice(1)) <= seq && Object.keys(m).every(key => missingFields.has(key)) &&
    [m.item, m.insufficiency, m.decisionImpact].every(value => typeof value === 'string'));
}
// Only patient-specific editable fields belong to a plan's use at one location.
const grades = new Set(['', '1A', '1B', '2A', '2B', '3']);
function validPlan(p) {
  if (p.tier !== undefined && !grades.has(p.tier)) return false;
  if (p.adjustment !== undefined && typeof p.adjustment !== 'string') return false;
  if (p.details !== undefined && (!object(p.details) || !Object.values(p.details).every(object))) return false;
  if (['guide', 'version', 'evidenceLocation', 'level'].some(k => Object.hasOwn(p, k))) return false;
  return p.drugs === undefined || (Array.isArray(p.drugs) &&
    p.drugs.every(d => object(d) && typeof d.safetyKey === 'string' && ID.test(d.safetyKey) && !Object.hasOwn(d, '剂量/方案')) &&
    new Set(p.drugs.map(d => d.safetyKey)).size === p.drugs.length);
}
function validUses(owner, ids) {
  if (!object(owner)) return false;
  if (!Object.hasOwn(owner, 'planUses')) return true;
  return object(owner.planUses) && Object.entries(owner.planUses).every(([id, patch]) =>
    ID.test(id) && ids.has(id) && object(patch) && Object.entries(patch).every(([key, value]) => {
      if (key === 'tier') return grades.has(value);
      if (['scenario', 'intent', 'reasoning', 'adjustment'].includes(key)) return typeof value === 'string';
      if (['basedOn', 'facts'].includes(key)) return Array.isArray(value) && value.every(v => typeof v === 'string' && ID.test(v));
      if (key === 'safetySeq') return integer(value);
      if (key === 'safetyNotes') return rows(value) && value.every(n => typeof n.text === 'string' && typeof n.subject === 'string');
      return key === 'safetyRules' && Array.isArray(value) && value.every(object);
    }));
}
function validTaskPlans(p, ids) {
  const nodes = p.network?.nodes || [];
  const branches = s => (s.missingLinks || []).flatMap(l => l.branches);
  const edgePlans = e => [nodes.find(n => n.id === e.to)?.plan, ...(e.extraPlans || [])].filter(Boolean);
  const direct = s => new Set([...s.plans, ...nodes.filter(n => n.stage === s.id).map(n => n.plan)].filter(Boolean));
  for (const s of p.stages) {
    if ((s.scenario !== undefined && typeof s.scenario !== 'string') || /^J\d+$/.test(s.ref)) return false;
    if (!s.plans.every(id => ids.has(id)) || !validUses(s, ids) ||
        Object.keys(s.planUses || {}).some(id => !direct(s).has(id))) return false;
    if (s.missingLinks !== undefined && (!Array.isArray(s.missingLinks) ||
      !s.missingLinks.every(l => object(l) && Array.isArray(l.branches)))) return false;
    if (!branches(s).every(b => object(b) && Array.isArray(b.plan_ids) && b.plan_ids.every(id => ids.has(id)) && validUses(b, ids) &&
      Object.keys(b.planUses || {}).every(id => b.plan_ids.includes(id)))) return false;
  }
  if (nodes.some(n => n.edges.some(e => !validUses(e, ids) ||
    Object.keys(e.planUses || {}).some(id => !edgePlans(e).includes(id))))) return false;
  return (p.relations === undefined || Array.isArray(p.relations) && p.relations.every(r => {
    if (!object(r)) return false;
    if (r.safety === true) return !r.stage_id && !r.missing_id && !r.outcome_id && !r.node_id && !r.edge_id &&
      r.type === 'contraindicated' && r.plan_ids === undefined &&
      r.from !== r.to && ids.has(r.from) && ids.has(r.to);
    const stage = p.stages.find(s => s.id === r.stage_id);
    if (!stage || !['alternative', 'concurrent', 'sequential'].includes(r.type) ||
      !Array.isArray(r.plan_ids) || r.plan_ids.length < 2 || new Set(r.plan_ids).size !== r.plan_ids.length ||
      Object.hasOwn(r, 'from') || Object.hasOwn(r, 'to')) return false;
    let members = direct(stage);
    if (r.missing_id || r.outcome_id) {
      if (!r.missing_id || !r.outcome_id || r.node_id || r.edge_id) return false;
      members = new Set(stage.missingLinks?.find(l => l.missing_id === r.missing_id)?.branches
        .find(b => b.outcome_id === r.outcome_id)?.plan_ids);
    } else if (r.node_id || r.edge_id) {
      const edge = nodes.find(n => n.id === r.node_id && n.stage === stage.id)?.edges.find(e => e.planEdgeId === r.edge_id);
      if (!r.edge_id || !edge) return false;
      members = new Set(edgePlans(edge));
    }
    return r.plan_ids.every(id => ids.has(id) && members.has(id));
  }));
}
function validGroupDraft(rel, ids) {
  if (!object(rel?.editor) || !object(rel.draft)) return false;
  const key = rel.editor.key;
  return !Object.hasOwn(rel.draft, 'from') && !Object.hasOwn(rel.draft, 'to') &&
    typeof key === 'string' && (!key || /^(?:gap:[\w-]+:[\w-]+|node:[\w-]+:\d+)$/.test(key)) &&
    ['alternative', 'sequential', 'concurrent'].includes(rel.draft.type) && Array.isArray(rel.draft.plan_ids) &&
    rel.draft.plan_ids.every(id => ids.has(id)) && typeof rel.draft.param === 'string' && typeof rel.draft.note === 'string';
}
function validPath(p) {
  return rows(p.stages) && p.stages.every(s => Array.isArray(s.plans) &&
    s.plans.every(id => typeof id === 'string' && ID.test(id))) &&
    (p.stageLinks === undefined || (Array.isArray(p.stageLinks) && p.stageLinks.every(validConnection))) &&
    (!p.network || (rows(p.network.nodes) && p.network.nodes.every(validNode)));
}
// A referenced plan may change names, but must belong to this same draft.
function validIssues(issues, plans, seq) {
  if (!integer(seq) || !rows(issues)) return false;
  const ids = new Set(plans.map(p => p.id));
  return issues.every(row => keys(row, ['id', 'problem', 'action', 'management', 'planIds']) &&
    /^C\d{3,}$/.test(row.id) && Number(row.id.slice(1)) > 0 && Number(row.id.slice(1)) <= seq &&
    [row.problem, row.action, row.management].every(value => typeof value === 'string') &&
    Array.isArray(row.planIds) && new Set(row.planIds).size === row.planIds.length &&
    row.planIds.every(id => ids.has(id)));
}
// Each stage represents exactly one decision. Parallel stages share an order, never a container.
function validTreatmentStages(phases, paths) {
  const remaining = new Set(paths.flatMap(p => p.stages.map(s => p.id + '/' + s.id)));
  return rows(phases) && phases.every(phase =>
    keys(phase, Object.hasOwn(phase, 'order') ? ['id', 'name', 'tasks', 'order'] : ['id', 'name', 'tasks']) &&
    (phase.order === undefined || (integer(phase.order) && phase.order > 0)) &&
    /^PH[1-9][0-9]*$/.test(phase.id) && typeof phase.name === 'string' &&
    Array.isArray(phase.tasks) && phase.tasks.length === 1 && phase.tasks.every(t =>
      keys(t, ['pid', 'sid']) && typeof t.pid === 'string' && typeof t.sid === 'string' &&
      ID.test(t.pid) && ID.test(t.sid) && remaining.delete(t.pid + '/' + t.sid))) && remaining.size === 0;
}
function validDraft(draft) {
  if (!keys(draft, ['version', 'facts', 'annotations', 'review', 'pathwayId', 'autoPathId', 'counters',
    'templates', 'rubrics', 'gap', 'node', 'relation', 'picker']) || draft.version !== 5) return false;
  const { annotations: a, review, counters } = draft;
  const annotations = ['cancer', 'scenario', 'judgments', 'missingInformation', 'existingIssues', 'plans',
    'negativeRubrics', 'paths', 'checklist', 'treatmentStages'];
  if (!keys(a, annotations) || !rows(a.plans) || !object(counters) ||
      !['judgment', 'missing', 'issue', 'plan', 'path', 'rubric'].every(k => integer(counters[k])) ||
      !['gaps', 'stages', 'relations'].every(k => pairs(counters[k]) && counters[k].every(pair => integer(pair[1])))) return false;
  const ids = new Set(a.plans.map(p => p.id));
  return rows(draft.facts) && draft.facts.every(f => /^F\d+$/.test(f.id) && typeof f.text === 'string') &&
    typeof a.cancer === 'string' && typeof a.scenario === 'string' &&
    validJudgments(a.judgments, counters) && safeFields(draft, new Set(a.judgments.map(j => j.id))) &&
    validMissing(a.missingInformation, counters.missing) &&
    validIssues(a.existingIssues, a.plans, counters.issue) && rows(a.negativeRubrics) && rows(a.paths) &&
    Array.isArray(a.checklist) &&
    a.paths.every(validPath) && a.paths.every(p => validTaskPlans(p, ids)) &&
    validTreatmentStages(a.treatmentStages, a.paths) &&
    a.plans.every(validPlan) &&
    [draft.pathwayId, draft.autoPathId].every(id => id === '' || a.paths.some(p => p.id === id)) &&
    object(review) && pairs(review.drafts) && pairs(review.beforeDeletion) &&
    pairs(draft.templates) && pairs(draft.rubrics) &&
    (draft.picker === null || typeof draft.picker?.item === 'string') &&
    (draft.gap === null || (validUses(draft.gap?.edit?.branch, ids) && Array.isArray(draft.gap.queue))) &&
    (draft.node === null || (validNode(draft.node?.edit?.node) && Array.isArray(draft.node.edit.targets) &&
      draft.node.edit.targets.every(validNode) && draft.node.edit.node.edges.every(e => validUses(e, ids)) &&
      Array.isArray(draft.node.queues))) &&
    (draft.relation === null || validGroupDraft(draft.relation, ids));
}

function material(root, id) {
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));
  const entry = catalog.find(item => item.id === id);
  if (!entry) fail(404, 'unknown_case');
  if (entry.source !== (id === '02-30' ? 'case30' : id)) fail(500, 'invalid_catalog');
  const bytes = fs.readFileSync(path.join(root, 'metadata', entry.source + '.json'));
  const metadata = JSON.parse(bytes);
  if (metadata.id !== id) fail(500, 'invalid_metadata');
  // Metadata also contains the digest of each individual report.
  return { hash: createHash('sha256').update(bytes).digest('hex'),
    facts: metadata.seed?.facts ?? metadata.extractedFacts ?? [] };
}

function readRecord(file, id, hash) {
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { case_id: id, material_hash: hash, revision: 0, updated_at: null, draft: null };
  }
  const row = JSON.parse(content);
  if (row.case_id !== id || !integer(row.revision) || !row.revision || !REQUEST_ID.test(row.request_id) ||
      !HASH.test(row.material_hash) || !Number.isFinite(Date.parse(row.updated_at)) || !validDraft(row.draft)) {
    fail(500, 'invalid_record');
  }
  if (row.material_hash !== hash) fail(409, 'material_changed');
  return row;
}

// Never truncate the current revision. A crash can leave a private temporary
// file but cannot promote a partial body to the next readable revision.
function replaceRecord(file, row) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(row));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
    if (process.platform !== 'win32') {
      const dir = fs.openSync(path.dirname(file), 'r');
      try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
    }
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

async function body(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) fail(415, 'json_required');
  if (Number(req.headers['content-length']) > LIMIT) fail(413, 'too_large');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > LIMIT) fail(413, 'too_large');
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    fail(400, 'invalid_json');
  }
  if (!keys(data, ['case_id', 'material_hash', 'base_revision', 'request_id', 'draft']) ||
      !integer(data.base_revision) || !REQUEST_ID.test(data.request_id) ||
      !HASH.test(data.material_hash) || !validDraft(data.draft)) fail(422, 'invalid_draft');
  return data;
}

function createDraftHandler({ root, directory, behindNginx = false }) {
  const storage = path.resolve(directory);
  const web = path.resolve(root);
  if (storage === web || storage.startsWith(web + path.sep)) throw new Error('Draft directory must be outside the site');
  return async function drafts(req, res) {
    try {
      const id = req.url.slice(PREFIX.length);
      if (!req.url.startsWith(PREFIX) || !/^(case\d{2,12}|02-30)$/.test(id)) fail(404, 'unknown_case');
      if (!['GET', 'HEAD', 'PUT'].includes(req.method)) fail(405, 'method_not_allowed');
      const proto = behindNginx ? req.headers['x-forwarded-proto'] : 'http';
      const origin = proto + '://' + req.headers.host;
      if (req.headers['x-annotation-draft'] !== '1' ||
          ((req.method === 'PUT' || req.headers.origin) && req.headers.origin !== origin) ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) fail(403, 'same_origin_required');

      const data = req.method === 'PUT' ? await body(req) : null;
      // No await between reading the current record and renaming its successor.
      // All writers for this directory use this one service process.
      const { hash, facts } = material(web, id);
      const file = path.join(storage, id + '.json');
      const current = readRecord(file, id, hash);
      const { case_id, material_hash, revision, updated_at } = current;
      const meta = { case_id, material_hash, revision, updated_at };
      if (req.method === 'HEAD') {
        res.setHeader('X-Annotation-Revision', revision);
        res.setHeader('X-Annotation-Material', hash);
        return send(res, 200, null);
      }
      if (!data) return send(res, 200, { ...meta, draft: current.draft });
      if (data.case_id !== id || data.material_hash !== hash) fail(409, 'material_changed');
      const { base_revision, request_id, draft } = data;
      // Deletions are review decisions. Dropping the source rows would make
      // restoration and the original-vs-edited export comparison impossible.
      const ids = new Set(draft.facts.map(f => f.id));
      if (facts.some(f => !ids.has(f.id)) || draft.review.drafts.some(([key]) => !ids.has(key))) {
        fail(422, 'missing_source_fact');
      }
      if (current.request_id === request_id) {
        // A retry after a lost response must acknowledge exactly the same edit.
        if (base_revision + 1 === revision && JSON.stringify(current.draft) === JSON.stringify(draft)) {
          return send(res, 200, { ...meta, request_id });
        }
        fail(409, 'request_conflict');
      }
      if (base_revision !== revision) return send(res, 409, { ...meta, error: 'revision_conflict' });
      // Even after deleting a row, a later save must not make its ID available for reuse.
      if (current.draft && ['judgment', 'issue', 'missing'].some(k => draft.counters[k] < current.draft.counters[k])) {
        fail(422, 'invalid_counter_history');
      }
      const next = { ...meta, revision: revision + 1, updated_at: new Date().toISOString(), request_id };
      fs.mkdirSync(storage, { recursive: true, mode: 0o700 });
      replaceRecord(file, { ...next, draft });
      send(res, 200, next);
    } catch (error) {
      // Never log a request, a saved record, an authorization header or medical text.
      if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'storage_error' });
    }
  };
}

module.exports = { createDraftHandler, validDraft, PREFIX };

if (require.main === module) {
  const { WEB_ROOT, STATE_DIRECTORY, RUNTIME_DIRECTORY } = process.env;
  const socket = path.join(RUNTIME_DIRECTORY, 'api.sock');
  const handler = createDraftHandler({ root: WEB_ROOT, directory: STATE_DIRECTORY, behindNginx: true });
  const server = http.createServer(handler);
  server.listen(socket, () => fs.chmodSync(socket, 0o660));
  process.on('SIGTERM', () => {
    server.close();
    server.closeIdleConnections();
  });
}
