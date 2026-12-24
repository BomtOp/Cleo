'use client';
import { type Look, mark, type Mood, person, pixel, type Status, useLook } from '@cleo/shared';
import Link from 'next/link';
import { type ReactNode, useId } from 'react';
import { photoUrl } from '@/lib/data';

/** Our own drawings, never anything typed by a person, so setting HTML is safe here. */
const Svg = ({ html, className }: { html: string; className?: string }) => <span className={className} aria-hidden dangerouslySetInnerHTML={{ __html: html }} />;

export const Mark = ({ is }: { is: Status }) => <Svg className="mark" html={mark(is)} />;
export const Tag = ({ is, children }: { is: Status; children: ReactNode }) => <span className="tag"><Mark is={is} />{children}</span>;
export const Figure = ({ look, mood = 'happy', className = '' }: { look: Look; mood?: Mood; className?: string }) => <Svg className={`fig ${className}`} html={person(look, mood)} />;
/** Their own photo if they've added one, otherwise their character. */
export function Face({ id, photo }: { id: number; photo?: string }) {
  const look = useLook(id);
  // eslint-disable-next-line @next/next/no-img-element
  return photo ? <img className="face" src={photoUrl(photo, true)} alt="" /> : <Svg className="face" html={person(look)} />;
}
export const Walker = ({ colour }: { colour: string }) => <Svg className="px" html={pixel(colour)} />;

/** The website's building blocks. The phone app has the same names with the same props, so screens can be shared. */
export const Panel = ({ title, children, side }: { title?: ReactNode; children: ReactNode; side?: boolean }) => (
  <section className={`panel ${side ? 'side' : ''}`}>{title && <h2>{title}</h2>}{children}</section>
);

type BtnProps = { go?: boolean | null | 0; small?: boolean; href?: string; busy?: boolean; disabled?: boolean; onClick?: () => void; children: ReactNode };
/** `go` is orange. Use it once per screen, for the next thing to do. */
export function Btn({ go, small, href, busy, disabled, onClick, children }: BtnProps) {
  const c = `btn ${go ? 'go' : ''} ${small ? 'sm' : ''}`;
  return href ? <Link className={c} href={href}>{children}</Link> : <button type="button" className={c} aria-busy={busy} disabled={disabled} onClick={onClick}>{children}</button>;
}
/** Sends the form it's in. */
export const Submit = ({ go, busy, disabled, children }: { go?: boolean; busy?: boolean; disabled?: boolean; children: ReactNode }) => <button className={`btn ${go ? 'go' : ''}`} aria-busy={busy} disabled={disabled}>{children}</button>;
export const Form = ({ panel, submit, children }: { panel?: boolean; submit: () => void; children: ReactNode }) => <form className={panel ? 'panel' : undefined} onSubmit={(e) => { e.preventDefault(); submit(); }}>{children}</form>;
export const Acts = ({ children }: { children: ReactNode }) => <div className="acts">{children}</div>;
export const TextBtn = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <button type="button" className="link" onClick={onClick}>{children}</button>;
export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => <Link className="link" href={href}>{children}</Link>;

export const Oops = ({ children }: { children: ReactNode }) => <div role="alert">{children ? <p className="oops"><Mark is="bad" /><span>{children}</span></p> : null}</div>;
export const Good = ({ children }: { children: ReactNode }) => <p className="oops"><Mark is="ok" /><span>{children}</span></p>;
export const Why = ({ items }: { items: [Status, ReactNode][] }) => <ul className="why">{items.map(([s, t], i) => <li key={i}><Mark is={s} /><span>{t}</span></li>)}</ul>;

export const Rows = ({ children }: { children: ReactNode }) => <ul className="rows">{children}</ul>;
/** One line in a list: an optional time or face, a name, a detail, and what's at the end. */
export function Row({ lead, title, detail, end, later, children }: { lead?: ReactNode; title: ReactNode; detail?: ReactNode; end?: ReactNode; later?: boolean; children?: ReactNode }) {
  return (
    <li className={`${lead ? 't' : ''} ${later ? 'later' : ''}`}>
      {lead}
      <span><b>{title}</b>{detail && <small>{detail}</small>}</span>
      <span className="end">{end}</span>
      {children && <div className="under">{children}</div>}
    </li>
  );
}
export const None = ({ children }: { children: ReactNode }) => <p className="none">{children}</p>;

export function Pick({ on, wide, children, note, end, onClick }: { on: boolean; wide?: boolean; note?: ReactNode; end?: ReactNode; children: ReactNode; onClick: () => void }) {
  return <button type="button" className={`pick ${wide ? 'wide' : ''}`} aria-pressed={on} onClick={onClick}><span>{children}{note && <small>{note}</small>}</span>{end}</button>;
}
export const Picks = ({ children }: { children: ReactNode }) => <div className="picks">{children}</div>;

export function Switch({ on, set, children, note, disabled }: { on: boolean; set: (v: boolean) => void; children: ReactNode; note?: ReactNode; disabled?: boolean }) {
  return <button type="button" className="sw" role="switch" aria-checked={on} disabled={disabled} onClick={() => set(!on)}><span>{children}{note && <small>{note}</small>}</span><i /></button>;
}

type FieldProps = { label: string; hint?: string; error?: string; value: string | number; set: (v: string) => void; type?: string; area?: boolean; options?: [string | number, string][];
  placeholder?: string; min?: string | number; max?: string | number; minLength?: number; maxLength?: number; required?: boolean; autoComplete?: string; inputMode?: 'numeric' };
export function Field({ label, hint, error, value, set, area, options, type = 'text', ...rest }: FieldProps) {
  const id = useId();
  const shared = { id, value, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}e` : undefined, ...rest };
  return (
    <div className="f">
      <label htmlFor={id}>{label}</label>
      {options ? <select {...shared} onChange={(e) => set(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        : area ? <textarea rows={3} {...shared} onChange={(e) => set(e.target.value)} />
        : <input type={type} {...shared} onChange={(e) => set(e.target.value)} />}
      {hint && <small>{hint}</small>}
      {error && <p className="oops" id={`${id}e`}><Mark is="bad" /><span>{error}</span></p>}
    </div>
  );
}
export const Pair = ({ children }: { children: ReactNode }) => <div className="pair">{children}</div>;
/** Extra controls that most visits don't need. */
export const More = ({ label, children }: { label: string; children: ReactNode }) => <details className="more"><summary>{label}</summary>{children}</details>;
export const Meter = ({ part, of, label }: { part: number; of: number; label: string }) => (
  <div className="meter" role="img" aria-label={label}><i style={{ width: `${Math.min(100, of ? (part / of) * 100 : 0)}%` }} className={part > of ? 'over' : ''} /></div>
);

type Kids = { children?: ReactNode };
export const Big = ({ children }: Kids) => <p className="big" aria-live="polite">{children}</p>;
export const P = ({ children }: Kids) => <p>{children}</p>;
/** A longer piece someone wrote, with its paragraphs kept apart. */
export const Passage = ({ text }: { text: string }) => <div className="passage">{text.split(/\n\s*\n/).map((t, i) => <p key={i}>{t}</p>)}</div>;
export const Small = ({ children }: Kids) => <small className="note">{children}</small>;
export const H2 = ({ children }: Kids) => <h2 className="again">{children}</h2>;
export const B = ({ children }: Kids) => <b>{children}</b>;
export const Br = () => <br />;
export const Time = ({ children }: Kids) => <time>{children}</time>;
export const Word = ({ children }: Kids) => <span className="tag">{children}</span>;
export const Flex = ({ children }: Kids) => <span className="flex">{children}</span>;
export const Links = ({ children }: Kids) => <span className="links">{children}</span>;
export const Group = ({ children }: Kids) => <div>{children}</div>;
/** A column of panels. `side` keeps it in view next to a long list on wide screens. */
export const Stack = ({ side, children }: Kids & { side?: boolean }) => <div className={`stack ${side ? 'side' : ''}`}>{children}</div>;
export const Sk = () => <div className="sk" />;
export const NameLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href}>{children}</Link>;
export const NameBtn = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button type="button" onClick={onClick}><b>{children}</b></button>;
export const Nums = ({ items }: { items: [string | number, string][] }) => <div className="nums">{items.map(([n, t]) => <div key={t}><b>{n}</b>{t}</div>)}</div>;
export const Chips = ({ list, on, flip }: { list: string[]; on: string[]; flip: (t: string) => void }) => <div className="chips">{list.map((t) => <button key={t} type="button" className="chip" aria-pressed={on.includes(t)} onClick={() => flip(t)}>{t}</button>)}</div>;
export const Slider = ({ label, say, min, max, step, value, set, ends }: { label: string; say: string; min: number; max: number; step: number; value: number; set: (v: number) => void; ends: [string, string] }) => <>
  <input type="range" aria-label={label} aria-valuetext={say} min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} />
  <div className="ends"><span>{ends[0]}</span><span>{ends[1]}</span></div>
</>;
// eslint-disable-next-line @next/next/no-img-element
export const Qr = ({ code }: { code: string }) => <><img className="qr" src={`/api/me/tickets/${code}/qr.svg`} alt={`QR code for ticket ${code}`} width={260} height={260} /><p className="code">{code}</p></>;
/** The backend marks the matching words with [[ ]]. */
export const Marked = ({ text }: { text: string }) => <>{text.split(/\[\[|\]\]/).map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : s))}</>;
export const MonthGrid = ({ blanks, days, choose }: { blanks: number; days: { n: number; kind: string; today: boolean; count?: number; on?: boolean }[]; choose?: (n: number) => void }) => (
  <div className={`month ${choose ? 'press' : ''}`} aria-hidden={!choose}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <small key={i}>{d}</small>)}{Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
    {days.map((d) => (choose ? <button key={d.n} type="button" className={`${d.kind} ${d.today ? 'today' : ''}`} aria-pressed={!!d.on} aria-label={`${d.n}, ${d.count ? `${d.count} on` : 'nothing on'}`} onClick={() => choose(d.n)}>{d.n}{!!d.count && <i>{'•'.repeat(Math.min(3, d.count))}</i>}</button>
      : <span key={d.n} className={`${d.kind} ${d.today ? 'today' : ''}`}>{d.n}</span>))}</div>
);
/** A chart of who answers to whom. A card folds away the people under it. */
export const Tree = ({ children }: Kids) => <ul className="tree">{children}</ul>;
export const Branch = ({ card, under, wide, children }: { card: ReactNode; under: number; wide?: boolean; children?: ReactNode }) => (
  <li><div className="twig">{card}</div>{!!under && <details open><summary>{under === 1 ? '1 place' : `${under} places`} under them</summary><ul className={wide ? 'fan' : ''}>{children}</ul></details>}</li>
);

/** datetime-local works in the browser's own time zone; the backend stores UTC. */
export const toLocal = (d: string | Date) => {
  const x = new Date(d);
  return new Date(+x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const fromLocal = (s: string) => new Date(s).toISOString();
export const valid = (s: string) => !!s && !Number.isNaN(+new Date(s));
