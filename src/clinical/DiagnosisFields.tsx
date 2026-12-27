import { editor, review, state } from '../engine';
import type { ClinicalPart, Judgment, SubtypeRow, TNMRow } from '../types';

const codes = editor.clinicalCodes;
const names = { stage: '分期', subtype: '分型' };
const typeNames: Record<string, string> = {
  cTNM: 'cTNM · 临床', pTNM: 'pTNM · 病理', ycTNM: 'ycTNM · 治疗后临床',
  ypTNM: 'ypTNM · 治疗后病理', rTNM: 'rTNM · 复发', rcTNM: 'rcTNM · 复发临床',
  rpTNM: 'rpTNM · 复发病理', TNM: 'TNM · 未注明类型',
};

// 切换类别或癌种不覆盖已编辑的字段。只有当前类别、当前癌种的选择参与导出。
export function setCategory(item: Judgment, value: string) {
  if (item.fixed) return;
  if (value === editor.diagnosisCategory && state.cancer) {
    (item.clinicalByCancer ??= {})[state.cancer] ??= editor.initialClinicalSelection(true);
  }
  item.category = value;
}

interface ChoiceProps {
  label: string;
  options: string[];
  value: string;
  display?: Record<string, string>;
  onChange(value: string): void;
}

function Choice({ label, options, value, display, onChange }: ChoiceProps) {
  return <label className="clinical-choice">
    <span>{label}</span>
    <select className="sel" aria-label={label} value={value} data-pending={value === codes.pending}
      onChange={event => onChange(event.currentTarget.value)}>
      {options.map(v => <option key={v} value={v}>{display?.[v] ?? v}</option>)}
    </select>
  </label>;
}

interface Props {
  item: Judgment;
  part: ClinicalPart;
  refresh(): void;
}

export function DiagnosisFields({ item, part, refresh }: Props) {
  if (!state.cancer) return <span className="hint">请先在首页选择癌种。</span>;
  const options = codes.options(state.cancer);
  const current = item.clinicalByCancer?.[state.cancer] ?? editor.initialClinicalSelection(!!item.fixed);
  const rows = current[part];
  const draft = editor.clinicalSuggestion(part);
  const stage = part === 'stage';
  const diagnosis = item.fixed && editor.isDiagnosis(item);
  // 初次展示模型建议时，没有任何字段被医生核对过。
  const marked: Record<ClinicalPart, string[][]> = current.annotated ?? {
    stage: current.stage.map(() => []),
    subtype: current.subtype.map(() => []),
  };
  const siteVisible = current.subtype.length > 1 || current.subtype[0].site === '转移灶' || current.subtype[0].site === '复发灶';
  const changed = draft && (rows.length !== draft.rows.length || draft.rows.some((row, i) =>
    Object.entries(row).some(([key, value]) => (rows[i] as Record<string, string>)[key] !== value)));
  // 仅确认当前可见、仍与来源一致的建议，不连带确认隐藏字段。
  const unconfirmed = rows.map((row, i) => Object.entries(row)
    .filter(([key, value]) => (key !== 'site' || siteVisible) && value !== codes.pending &&
      !marked[part][i].includes(key) && (draft?.rows[i] as Record<string, string> | undefined)?.[key] === value)
    .map(([key]) => key));
  const canAdopt = diagnosis && draft && !draft.changed && unconfirmed.some(keys => keys.length);
  function commit() {
    if (diagnosis) {
      current.annotated = marked;
      const included = current.included ??= {};
      if (rows.some((row, i) => Object.entries(row).some(([key, value]) =>
        marked[part][i].includes(key) && value !== codes.pending))) included[part] = true;
      else delete included[part];
      // 选项改变后，自动部分重新放在正文末尾，手写文字仍留在原输入框。
      delete current.insertion;
    }
    (item.clinicalByCancer ??= {})[state.cancer] = current;
    refresh();
  }
  function adopt() {
    unconfirmed.forEach((keys, i) => marked[part][i].push(...keys));
    commit();
  }
  function set<T extends TNMRow | SubtypeRow>(row: T, key: keyof T & string) {
    return (value: T[keyof T & string]) => {
      row[key] = value;
      const fields = marked[part][rows.findIndex(r => r === row)];
      if (!fields.includes(key)) fields.push(key);
      commit();
    };
  }
  function add() {
    if (stage) current.stage.push(codes.blank('stage'));
    else current.subtype.push(codes.blank('subtype'));
    marked[part].push([]);
    commit();
  }
  const id = 'judgment-' + part + '-' + item.id;
  const remove = (i: number) => rows.length > 1 && <button type="button" className="clinical-remove"
    aria-label={'移除第 ' + (i + 1) + ' 条' + names[part]} onClick={() => { rows.splice(i, 1); marked[part].splice(i, 1); commit(); }}>×</button>;

  return <div className="clinical-fixed" id={id} role="group" aria-label={names[part]}>
    {stage ? current.stage.map((row, i) =>
      <div className="clinical-record tnm-record" key={i} role="group" aria-label={'第 ' + (i + 1) + ' 条分期'}>
        <Choice label="分期类型" options={options.stage.type} value={row.type} display={typeNames} onChange={set(row, 'type')} />
        <Choice label="T" options={options.stage.t} value={row.t} onChange={set(row, 't')} />
        <Choice label="N" options={options.stage.n} value={row.n} onChange={set(row, 'n')} />
        <Choice label="M" options={options.stage.m} value={row.m} onChange={set(row, 'm')} />
        <Choice label="分期组别" options={options.stage.group} value={row.group} onChange={set(row, 'group')} />
        {remove(i)}
      </div>) : current.subtype.map((row, i) =>
      <div className={'clinical-record ' + (siteVisible ? 'typing-record with-site' : 'typing-record')}
        key={i} role="group" aria-label={'第 ' + (i + 1) + ' 条分型'}>
        {siteVisible && <Choice label="标本来源" options={options.subtype.site} value={row.site} onChange={set(row, 'site')} />}
        <Choice label="分子分型" options={options.subtype.molecular} value={row.molecular} onChange={set(row, 'molecular')} />
        <Choice label="病理类型" options={options.subtype.pathology} value={row.pathology} onChange={set(row, 'pathology')} />
        {remove(i)}
      </div>)}
    <div className="clinical-foot">
      {draft && draft.factIds.length ? <details className="clinical-sources">
        <summary>
          <span className={draft.changed ? 'draft-warning' : ''}>{draft.changed ? '来源已修改或删除，请重新核对' :
            changed ? '查看模型原建议' : current.included?.[part] && !canAdopt ? '已采用预填' : '模型预填，待核对'}</span>
          {' · ' + draft.factIds.join('、')}
        </summary>
        {canAdopt && <button type="button" className="clinical-add" onClick={adopt}>确认{names[part]}预填</button>}
        {changed && <div>原建议　{codes.format(part, draft.rows)}</div>}
        {draft.sources.map((f, i) => <div key={draft.factIds[i]}><b>{draft.factIds[i]}</b>　{!f || f.action === 'rejected' ?
          '已删除' : review.drafts.get(f.id)?.text ?? f.text}</div>)}
      </details> : <span className="hint">资料不足时保留「待确认」</span>}
      <button type="button" className="clinical-add" onClick={add}>{stage ? '＋ 添加分期' : '＋ 添加标本'}</button>
    </div>
  </div>;
}
