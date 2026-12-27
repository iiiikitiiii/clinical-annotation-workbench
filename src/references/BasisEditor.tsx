import { Fragment, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { data, editor, state } from '../engine';
import type { Basis, BasisEntry, Reference, WithBasis } from '../types';
import { addReferences, basisEntries, changeSource, changeType, manualMode, referenceNote, removeBasis } from './basis';
import { citedReference } from './citations';

const opened = new WeakMap<WithBasis, boolean>();
const labels = editor.JUDGMENT_BASIS_TYPES;
function basisSummary(basis: Basis) {
  // 原指南用语跟随具体版本和条款，收起编辑器后也能核对。
  const level = basis.type === 'guideline' && basis.level?.trim();
  return [labels[basis.type], basis.name?.trim(), basis.location?.trim(), level && '指南原级别 ' + level].filter(Boolean).join(' · ');
}

interface BasisProps {
  item: WithBasis;
  index: number;
  prefix: 'jb' | 'pb';
}

function availableReferences() {
  return state.cancer ? editor.referencesByCancer[state.cancer] : [];
}

function referenceLabel(ref: Reference) {
  const note = referenceNote(ref, data.visitDate);
  return note ? ref.name + '（' + note + '）' : ref.name;
}

export function BasisSummary({ item }: { item: WithBasis }) {
  const refs = availableReferences();
  return <>{basisEntries(item).map(({ basis }, i) => {
    if (!basis?.type) return null;
    const ref = citedReference(basis, refs);
    return <div key={i}>{ref ? <a href={ref.url} target="_blank" rel="noopener noreferrer">{basisSummary(basis)} ↗</a>
      : basisSummary(basis)}{ref && <span className="hint"> {referenceNote(ref, data.visitDate)}</span>}</div>;
  })}</>;
}

// 勾选暂存于面板，点「添加所选」才写入标注。已引用的同一版本不能重复勾选。
function ReferencePicker({ item, refresh }: { item: WithBasis; refresh(): void }) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [selected, setSelected] = useState<Reference[]>([]);
  const entries = basisEntries(item);
  const existing = (r: Reference) => entries.some(e => e.basis?.type === r.type && e.basis.name === r.name);
  const refs = availableReferences();
  const additions = selected.filter(r => !existing(r));
  function close() {
    setSelected([]);
    panel.current!.open = false;
    panel.current!.querySelector('summary')?.focus({ preventScroll: true });
  }
  return <details className="jb-multi" ref={panel} onToggle={e => { if (!e.currentTarget.open) setSelected([]); }}>
    <summary>多选预置资料</summary>
    <div className="jb-list">
      {['guideline', 'standard', 'consensus'].map(type => {
        const group = refs.filter(r => r.type === type);
        return group.length > 0 && <fieldset key={type}><legend>{labels[type]}</legend>
          {group.map(r => <label key={r.name}>
            <input type="checkbox" checked={existing(r) || selected.includes(r)} disabled={existing(r)}
              onChange={e => setSelected(e.currentTarget.checked ? [...selected, r] : selected.filter(v => v !== r))} />
            <span>{referenceLabel(r)}</span>
          </label>)}
        </fieldset>;
      })}
    </div>
    <div className="jb-actions">
      <button type="button" className="mini-btn" disabled={!additions.length} onClick={() => {
        addReferences(item, additions);
        close();
        refresh();
      }}>添加所选（{additions.length}）</button>
      <button type="button" className="mini-btn" onClick={close}>取消</button>
    </div>
  </details>;
}

export function BasisEditor({ item, index, prefix }: BasisProps) {
  const body = useRef<HTMLDivElement>(null);
  const [, refresh] = useReducer(v => v + 1, 0);
  const label = prefix === 'pb' ? '方案依据' : '判断依据';
  const instruction = prefix === 'pb'
    ? '填写方案引用的指南、研究或说明书及具体出处。患者的检查结果和用药史请关联事实。'
    : '请填写参考文献或标准，注明版本及章节、表号或 DOI。病历、检查和会诊记录请在「关联事实」中选择。只复述病史时留空。';
  const entries = basisEntries(item);
  const filled = entries.some(e => e.basis?.type);
  const open = opened.get(item) ?? (prefix === 'jb' || (prefix === 'pb' && filled));
  function toggle(value: boolean) {
    opened.set(item, value);
    flushSync(refresh);
    body.current?.querySelector<HTMLElement>(value ? 'select' : 'button')?.focus({ preventScroll: true });
  }
  function focusRow(position: number) {
    flushSync(refresh);
    const row = body.current?.querySelectorAll<HTMLElement>('.jb-source')[position];
    row?.querySelector('select')?.focus();
  }
  const key = (i: number) => String(index) + (i ? '-' + (i + 1) : '');
  return <div className="row"><div className="lb">{label} <span className="jb-optional">按需填</span></div>
    <div className="vl" id={prefix + 'Body-' + index} ref={body}>
      {!open && (filled ?
        <div className="jb-preview"><div><BasisSummary item={item} /></div><button className="mini-btn" onClick={() => toggle(true)}>编辑依据</button></div>
        : <><button className="mini-btn" onClick={() => toggle(true)}>＋ 添加{label}</button>
          <div className="hint">{instruction}</div></>)}
      {open && <div className="jb-box">
        <div className="hint">{instruction}</div>
        {state.cancer && <ReferencePicker key={state.cancer} item={item} refresh={refresh} />}
        {entries.map((entry, i) => <div key={entries.length + '-' + i} className="jb-source" role="group" aria-label={'第 ' + (i + 1) + ' 条' + label}>
          {entries.length > 1 && <div className="jb-source-heading">
            <b>{label} {i + 1}</b>
            <button type="button" className="mini-btn danger" aria-label={'移除第 ' + (i + 1) + ' 条' + label}
              onClick={() => { removeBasis(item, i); focusRow(Math.min(i, entries.length - 2)); }}>移除</button>
          </div>}
          <SourceFields item={entry} prefix={prefix} index={key(i)} first={!i} refresh={refresh} />
        </div>)}
        <div className="jb-actions">
          <button className="mini-btn" onClick={() => toggle(false)}>收起</button>
          <button className="mini-btn" type="button" disabled={entries.some(e => !e.basis?.type)}
            onClick={() => { (item.additionalBases ??= []).push({}); focusRow(entries.length); }}>＋ 再加一条依据</button>
          {entries.length === 1 && filled && <button className="mini-btn danger" id={prefix + 'Remove-' + index}
            onClick={() => { removeBasis(item, 0); toggle(false); }}>移除依据</button>}
        </div>
      </div>}
    </div>
  </div>;
}

function SourceFields({ item, prefix, index, first, refresh }: {
  item: BasisEntry; prefix: BasisProps['prefix']; index: string; first: boolean; refresh(): void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const isPlan = prefix === 'pb';
  const label = isPlan ? '方案依据' : '判断依据';
  // 默认显示指南选择器。只有选择或填写具体出处后，才将默认类型写进标注。
  const draft = useRef<Basis>({ type: 'guideline', name: '', location: '' });
  const basis = !isPlan && !item.basis?.type ? draft.current : item.basis;
  const choices = availableReferences().filter(r => r.type === basis?.type);
  const manual = !!basis && manualMode(basis, choices);
  const citation = basis && citedReference(basis, choices);
  const inputId = prefix + 'Name-' + index;
  const [name, location, nameHint, locationHint] = editor.JUDGMENT_BASIS_FIELDS[basis?.type || 'default'] ?? editor.JUDGMENT_BASIS_FIELDS.default;

  function select(name: string) {
    if (!basis) return;
    changeSource(basis, choices, name);
    commitSource();
    flushSync(refresh);
    body.current?.querySelector<HTMLElement>(name ? '[data-reference-picker]' : '[data-reference-name]')?.focus({ preventScroll: true });
  }
  function commitSource() {
    if (basis === draft.current) {
      item.basis = (basis.name.trim() || basis.location.trim()) ? basis : undefined;
    }
  }
  const options = choices.map(r => <option value={r.name} key={r.name}>{referenceLabel(r)}</option>);
  const input = <input id={inputId} className="inp" data-reference-name="" value={basis?.name ?? ''} placeholder={nameHint}
    onChange={e => { if (basis) basis.name = e.target.value; commitSource(); refresh(); }} />;

  return <div ref={body}>
    <select id={prefix + 'Type-' + index} className="sel" aria-label={label + '资料类型'} value={basis?.type ?? ''}
      onChange={e => {
        const value = e.target.value;
        changeType(item, value);
        if (!isPlan && value === 'guideline' && !item.basis?.name && !item.basis?.location) item.basis = undefined;
        refresh();
      }}>
      <option value="" disabled>请选择资料类型</option>
      {Object.entries(labels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
    {first && <details className="jb-help"><summary>怎么选？</summary>
      <dl>{Object.entries(labels).map(([key, text]) => <Fragment key={key}>
        <dt>{text}</dt><dd>{editor.JUDGMENT_BASIS_HELP[key]}</dd>
      </Fragment>)}</dl>
    </details>}
    <div id={prefix + 'Fields-' + index}>
      {basis?.type && <>
        <div className="jb-fields">
          <div className="reference-name">
            {manual || !choices.length ? <>
              <label htmlFor={inputId}>{name}</label>
              {choices.length ? <div className="reference-entry">{input}
                <select className="reference-switch" data-reference-picker="" aria-label="改选预置资料" value="" onChange={e => select(e.target.value)}>
                  <option value="">选预置</option>{options}
                </select>
              </div> : input}
            </> : <label>{name}<select className="sel" data-reference-picker="" value={citation?.name ?? '__choose__'}
              onChange={e => select(e.target.value)}>
              <option disabled value="__choose__">请选择资料名称</option>
              {options}<option value="">手动输入资料名称…</option>
            </select></label>}
            {citation && <a href={citation.url} target="_blank" rel="noopener noreferrer">{manual ? '查看出处' : referenceLabel(citation)} ↗</a>}
          </div>
          <label>{location}<input className="inp" value={basis.location ?? ''} placeholder={locationHint}
            onChange={e => { basis.location = e.target.value; commitSource(); refresh(); }} /></label>
          {isPlan && basis.type === 'guideline' && <label>指南原级别（选填）<input className="inp" value={basis.level ?? ''}
            placeholder="按所引条款原文填写" onChange={e => { basis.level = e.target.value; refresh(); }} /></label>}
        </div>
        {basis.type === 'trial' && <div className="hint">直接引用某项临床试验的结果选此项，通过指南引用的，选「临床指南」。</div>}
      </>}
    </div>
  </div>;
}
