import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Place } from './places';

/** Флаг картинкой: эмодзи флагов в Windows не показываются. */
export const Flag = ({ of }: { of: Place }) => <img className="flag" src={`data:image/svg+xml,${encodeURIComponent(of.flag)}`} alt="" width={21} height={14} />;

type Props<T> = { label: string; placeholder: string; value: string; max: number; lead?: ReactNode; children?: ReactNode; find: (q: string) => T[]; row: (x: T) => { key: string; name: string; note: string; lead?: ReactNode }; onType: (v: string) => void; onPick: (x: T) => void };
/** Поле с поиском по списку. Своё значение тоже можно оставить. */
export function Picker<T>({ label, placeholder, value, max, lead, children, find, row, onType, onPick }: Props<T>) {
  const id = useId(), [open, setOpen] = useState(false), [q, setQ] = useState(''), [at, setAt] = useState(-1), list = open ? find(q) : [], box = useRef<HTMLUListElement>(null);
  const show = () => { if (!open) { setQ(''); setAt(-1); setOpen(true); } }, take = (x: T) => { onPick(x); setOpen(false); };
  const move = (n: number) => { setAt(n); box.current?.children[n]?.scrollIntoView({ block: 'nearest' }); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) return show(); if (list.length) move(e.key === 'ArrowDown' ? (at + 1) % list.length : (at <= 0 ? list.length : at) - 1); }
    else if (e.key === 'Enter' && open) { e.preventDefault(); const x = list[at] ?? (q ? list[0] : undefined); if (x) take(x); else setOpen(false); }
    else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false);
  };
  return <div className="pick"><label htmlFor={id}>{label}</label><div className="pbox">{lead && <span className="plead">{lead}</span>}
    <input id={id} className={lead ? 'has' : ''} role="combobox" aria-expanded={open} aria-controls={`${id}-l`} aria-autocomplete="list" aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined} autoComplete="off" maxLength={max} placeholder={placeholder} value={value}
      onFocus={e => { show(); e.target.select(); }} onClick={show} onBlur={() => setOpen(false)} onKeyDown={key} onChange={e => { setOpen(true); setQ(e.target.value); setAt(-1); onType(e.target.value); }} />
    {open && <ul id={`${id}-l`} ref={box} role="listbox" aria-label={label} onMouseDown={e => e.preventDefault()}>{list.map((x, i) => { const r = row(x); return <li key={r.key} id={`${id}-${i}`} role="option" aria-selected={r.name === value} className={i === at ? 'at' : ''} onClick={() => take(x)}>{r.lead}<b>{r.name}</b><small>{r.note}</small></li>; })}{!list.length && <li className="none">Not on the list. We will keep what you typed</li>}</ul>}</div>{children}</div>;
}
