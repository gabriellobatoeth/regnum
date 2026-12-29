import { useId, useRef, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import css from './controls.module.css';
import { Icon, type IconName } from './Icon';

type Kind = 'primary' | 'danger' | 'quiet';
export function Button({ kind, wide, small, icon, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; wide?: boolean; small?: boolean; icon?: IconName }) {
  return <button type="button" className={[css.button, kind && css[kind], wide && css.wide, small && css.small, className].filter(Boolean).join(' ')} {...rest}>{icon && <Icon name={icon} size={18} />}{children}</button>;
}
export function IconButton({ icon, label, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }) {
  return <button type="button" className={css.icon} aria-label={label} title={label} {...rest}><Icon name={icon} /></button>;
}
export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className={css.field}><label className={css.label} htmlFor={id}>{label}</label>{children(id)}</div>;
}
export const inputClass = css.input;
export const labelClass = css.label;

export function Segments<T extends string>({ label, value, options, onChange, hideLabel }: { label: string; value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault(); e.stopPropagation();
    const n = (options.findIndex((o) => o.value === value) + step + options.length) % options.length;
    onChange(options[n]!.value); (ref.current!.children[n] as HTMLElement).focus();
  };
  return (
    <div className={css.field}>
      {!hideLabel && <span className={css.label}>{label}</span>}
      <div ref={ref} className={css.segments} role="radiogroup" aria-label={label} onKeyDown={key}>
        {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} className={css.segment} onClick={() => onChange(o.value)}>{o.icon}{o.label}</button>)}
      </div>
    </div>
  );
}
export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return <div className={css.row}><span className={css.rowText}>{label}{hint && <small>{hint}</small>}</span>
    <button type="button" role="switch" aria-checked={value} aria-label={label} className={css.switch} onClick={() => onChange(!value)} /></div>;
}
export function Range({ label, value, min = 0, max = 1, step = 0.01, format = (v) => `${Math.round(v * 100)}%`, onChange }: { label: string; value: number; min?: number; max?: number; step?: number; format?: (v: number) => string; onChange: (v: number) => void }) {
  const id = useId();
  return <div className={css.range}><label htmlFor={id}>{label}</label>
    <input id={id} type="range" min={min} max={max} step={step} value={value} style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(Number(e.target.value))} /><output htmlFor={id}>{format(value)}</output></div>;
}
export const Rule = () => <div className={css.rule} aria-hidden><i /></div>;
