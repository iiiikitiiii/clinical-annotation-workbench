import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import clinicalCodes from '../references/clinical-codes.cjs';

// 预填与医生结论独立。原文、事实或癌种变化后，旧的模型建议不能随新材料发布。
export function clinicalInput(details) {
  const cancer = details.seed?.annotations.cancer ?? details.cancer;
  const facts = (details.seed?.facts ?? details.extractedFacts ?? []).map(({ id, text, status }) => ({ id, text, status }));
  const sources = details.reports.map(r => r.sha256);
  const hash = createHash('sha256').update(JSON.stringify({ cancer, facts, sources })).digest('hex');
  return { cancer, facts, hash };
}

export function validateClinicalDraft(result, input, id) {
  if (!clinicalCodes.validDraft(result, input.cancer, input.facts)) {
    throw new Error(id + ' 的分期分型预填内容或来源无效');
  }
  return result;
}

export function attachClinicalDrafts(library, folder) {
  const cases = new Map(library.map(({ entry, details }) => [entry.source + '.json', details]));
  for (const file of readdirSync(folder, { withFileTypes: true })) {
    const details = cases.get(file.name);
    if (!file.isFile() || !details) throw new Error('临床预填目录仅接受当前病例的 JSON 文件');
    let saved;
    try {
      saved = JSON.parse(readFileSync(join(folder, file.name), 'utf8'));
    } catch {
      throw new Error(details.id + ' 的临床预填数据无法读取');
    }
    const input = clinicalInput(details);
    if (saved?.id !== details.id || saved.hash !== input.hash) {
      throw new Error(details.id + ' 的原文或事实已经变化，请重新核对分期和分型');
    }
    validateClinicalDraft(saved.draft, input, details.id);
    details.clinicalDraft = { cancer: input.cancer, ...saved.draft };
  }
}
