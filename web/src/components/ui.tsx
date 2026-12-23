'use client';
import { type Look, lookFor, mark, type Mood, person, pixel, type Status } from '@cleo/shared';
import Link from 'next/link';
import { type ButtonHTMLAttributes, type ReactNode, useId } from 'react';

/** Our own drawings, never anything typed by a person, so setting HTML is safe here. */
const Svg = ({ html, className }: { html: string; className?: string }) => <span className={className} aria-hidden dangerouslySetInnerHTML={{ __html: html }} />;

export const Mark = ({ is }: { is: Status }) => <Svg className="mark" html={mark(is)} />;
export const Tag = ({ is, children }: { is: Status; children: ReactNode }) => <span className="tag"><Mark is={is} />{children}</span>;
export const Figure = ({ look, mood = 'happy', className = '' }: { look: Look; mood?: Mood; className?: string }) => <Svg className={`fig ${className}`} html={person(look, mood)} />;
export const Face = ({ id }: { id: number }) => <Svg className="face" html={person(lookFor(id))} />;
export const Walker = ({ colour }: { colour: string }) => <Svg className="px" html={pixel(colour)} />;

export const Panel = ({ title, children, className = '', id }: { title?: ReactNode; children: ReactNode; className?: string; id?: string }) => (
  <section className={`panel ${className}`} id={id}>{title && <h2>{title}</h2>}{children}</section>
);

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { go?: boolean; small?: boolean; href?: string };
/** `go` is orange. Use it once per screen, for the next thing to do. */
export function Btn({ go, small, href, className = '', children, ...rest }: BtnProps) {
  const c = `btn ${go ? 'go' : ''} ${small ? 'sm' : ''} ${className}`;
  return href ? <Link className={c} href={href}>{children}</Link> : <button type="button" className={c} {...rest}>{children}</button>;
}
export const Acts = ({ children }: { children: ReactNode }) => <div className="acts">{children}</div>;
export const TextBtn = ({ children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className="link" {...rest}>{children}</button>;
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

export function Pick({ on, wide, children, note, end, ...rest }: { on: boolean; wide?: boolean; note?: ReactNode; end?: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`pick ${wide ? 'wide' : ''}`} aria-pressed={on} {...rest}><span>{children}{note && <small>{note}</small>}</span>{end}</button>;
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

/** datetime-local works in the browser's own time zone; the backend stores UTC. */
export const toLocal = (d: string | Date) => {
  const x = new Date(d);
  return new Date(+x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const fromLocal = (s: string) => new Date(s).toISOString();
export const valid = (s: string) => !!s && !Number.isNaN(+new Date(s));
