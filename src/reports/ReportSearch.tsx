import { useLayoutEffect, useMemo, useState } from 'react';
import { data } from '../engine';
import { useUI } from '../store';
import { reportHits, textRanges } from './documents';

interface SearchOptions {
  label: string;
  query: string;
  count: number;
  position: number;
  change(value: string, position: number): void;
}

function SearchBox({ label, query, count, position, change }: SearchOptions) {
  function move(delta: number) {
    if (count > 1) change(query, (position + count + delta) % count);
  }
  return <div className="report-find" role="search" aria-label={label}>
    <input type="search" placeholder={label} aria-label={label} value={query}
      onChange={e => change(e.target.value, 0)}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); move(e.shiftKey ? -1 : 1); }
        if (e.key === 'Escape' && query) {
          e.preventDefault();
          e.stopPropagation();
          change('', 0);
        }
      }} />
    <output aria-live="polite">{query.trim() && (count ? (position + 1) + ' / ' + count : '无匹配')}</output>
    <button aria-label="上一个匹配" title="上一个匹配（Shift+Enter）" disabled={count < 2} onClick={() => move(-1)}>↑</button>
    <button aria-label="下一个匹配" title="下一个匹配（Enter）" disabled={count < 2} onClick={() => move(1)}>↓</button>
  </div>;
}

// 目录、连续阅读和放大视图共用同一份搜索索引，不依赖目标 iframe 已经挂载。
export function useHtmlSearch(dialog: boolean) {
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState(0);
  const results = useMemo(() => reportHits(data.reports, query), [query]);
  const hit = results[position];
  function change(value: string, next: number) {
    setQuery(value);
    setPosition(next);
  }
  useLayoutEffect(() => {
    if (dialog && hit) useUI.setState({ rawReport: hit.id });
  }, [dialog, hit]);
  const control = <SearchBox label="搜索全部原始报告" query={query} count={results.length}
    position={position} change={change} />;
  return { query, hit, control, clear: () => change('', 0) };
}

// 机器报告仍然是单独的文本材料。
export function TrialSearch() {
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState(0);
  const [count, setCount] = useState(0);
  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-trial-text]')!;
    const results = [...textRanges(root, query).values()];
    setCount(results.length);
    if (results.length) CSS.highlights.set('report-find-trial', new Highlight(...results));
    const range = results[position];
    if (range) {
      CSS.highlights.set('report-find-trial-current', new Highlight(range));
      window.scrollBy(0, range.getBoundingClientRect().top - innerHeight / 2);
    }
    return () => {
      CSS.highlights.delete('report-find-trial');
      CSS.highlights.delete('report-find-trial-current');
    };
  }, [query, position]);
  return <SearchBox label="搜索机器报告" query={query} count={count} position={position}
    change={(value, i) => { setQuery(value); setPosition(i); }} />;
}
