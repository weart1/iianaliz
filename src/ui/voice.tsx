import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';

type Heard = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type Rec = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; abort: () => void; onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
const engine = () => { const w = window as unknown as Record<string, (new () => Rec) | undefined>; return w.SpeechRecognition ?? w.webkitSpeechRecognition; };
const SPEAK: [string, string][] = [['ru-RU', 'Русский'], ['en-US', 'English'], ['pl-PL', 'Polski'], ['uk-UA', 'Українська'], ['de-DE', 'Deutsch'], ['es-ES', 'Español'], ['fr-FR', 'Français'], ['it-IT', 'Italiano'], ['pt-PT', 'Português'], ['nl-NL', 'Nederlands'], ['tr-TR', 'Türkçe']];
const WHY: Record<string, string> = { 'not-allowed': 'Браузер не дал доступ к микрофону. Разрешите его в настройках сайта рядом с адресом', 'service-not-allowed': 'Распознавание речи выключено в браузере или системе. Напишите текстом', 'audio-capture': 'Микрофон не найден', network: 'Нет связи с сервисом распознавания. Попробуйте ещё раз или напишите текстом', 'language-not-supported': 'Браузер не понимает этот язык. Выберите другой' };
const MAX = 4000, glue = (a: string, b: string) => { const t = b.trim(); return (!t ? a : a.trim() ? `${a.trimEnd()} ${t}` : t[0].toUpperCase() + t.slice(1)).slice(0, MAX); };

/** Текст, который можно надиктовать. Речь распознаёт браузер, к нам приходит только текст. */
export function Voice({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  const id = useId(), [can, setCan] = useState<boolean | null>(null), [on, setOn] = useState(false), [error, setError] = useState(''), [lang, setLang] = useState('ru-RU'), rec = useRef<Rec | null>(null), now = useRef(value); now.current = value;
  useEffect(() => { setCan(!!engine()); const mine = [localStorage.getItem('voice') ?? '', ...(navigator.languages.some(l => l.startsWith('ru')) ? ['ru'] : []), navigator.language]; setLang(mine.map(m => m && SPEAK.find(l => l[0].startsWith(m.slice(0, 2)))?.[0]).find(Boolean) || 'ru-RU'); return () => { const r = rec.current; rec.current = null; r?.abort(); }; }, []);
  const stop = () => { const r = rec.current; rec.current = null; setOn(false); r?.stop(); };
  const start = () => {
    const E = engine(); if (!E) return; setError(''); const r = new E(), phone = /android/i.test(navigator.userAgent); let base = now.current;
    // Chrome на Android повторяет фразы при непрерывной записи, поэтому там слушаем по одной фразе и начинаем снова.
    r.lang = lang; r.continuous = !phone; r.interimResults = true;
    r.onresult = e => { const all = Array.from(e.results), said = (list: typeof all) => list.map(x => x[0].transcript.trim()).join(' '); if (rec.current !== r && !all.every(x => x.isFinal)) return; now.current = glue(base, said(all)); onChange(now.current); };
    r.onerror = e => { if (e.error === 'no-speech' || e.error === 'aborted') return; rec.current = null; setOn(false); setError(WHY[e.error] ?? 'Не получилось распознать речь. Напишите текстом'); };
    // После паузы браузер сам прекращает слушать. Пока человек не нажал «Стоп», продолжаем.
    r.onend = () => { if (rec.current !== r) return; base = now.current; if (base.length >= MAX) return stop(); try { r.start(); } catch { stop(); } };
    rec.current = r; try { r.start(); setOn(true); } catch { rec.current = null; setError('Микрофон не включился. Попробуйте ещё раз'); }
  };
  return <div className="voice"><div className="vh"><label htmlFor={id}>{label} <span className="muted">по желанию</span></label>
    {can && <span className="vr"><select className="inline" aria-label="На каком языке вы говорите" value={lang} disabled={on} onChange={e => { setLang(e.target.value); localStorage.setItem('voice', e.target.value); }}>{SPEAK.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><button type="button" className={`btn${on ? ' rec' : ''}`} aria-pressed={on} onClick={on ? stop : start}><Icon n="mic" />{on ? 'Стоп' : 'Сказать голосом'}</button></span>}</div>
    <textarea id={id} rows={4} maxLength={MAX} placeholder={hint} value={value} onChange={e => { if (on) { const r = rec.current; rec.current = null; setOn(false); r?.abort(); } onChange(e.target.value); }} />
    <p className="vs" role="status">{on ? 'Слушаю, говорите. Текст появляется в поле, потом его можно поправить.' : error || (can === false ? 'Голосовой ввод работает в Chrome, Edge и Safari. Здесь напишите текстом.' : '')}</p></div>;
}
