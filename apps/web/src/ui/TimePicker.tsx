import { useState } from 'react';
import { TIME_PRESETS, categoryOf, formatTimeControl, type TimeControl } from '@regnum/shared';
import { t } from '@/i18n';
import { Range } from './controls';
import css from './Home.module.css';

const same = (a: TimeControl, b: TimeControl) => a.initial === b.initial && a.increment === b.increment;
export const describeTime = (tc: TimeControl) => tc.initial === 0 ? t.setup.unlimited : `${t.setup[categoryOf(tc) as 'blitz']} ${formatTimeControl(tc)}`;

export function TimePicker({ value, onChange }: { value: TimeControl; onChange: (tc: TimeControl) => void }) {
  const preset = TIME_PRESETS.some((c) => c.options.some((o) => same(o, value)));
  const [custom, setCustom] = useState(!preset);
  const option = (o: TimeControl, label: string, span = false) => (
    <button key={label} type="button" role="radio" aria-checked={!custom && same(o, value)} className={`${css.time} ${span ? css.span : ''}`} onClick={() => { setCustom(false); onChange(o); }}>{label}</button>
  );
  return (
    <div role="radiogroup" aria-label={t.setup.time} className={css.times}>
      {TIME_PRESETS.map((c) => (
        <div key={c.category} className={css.timeRow}>
          <span>{c.category === 'unlimited' ? t.setup.unlimited : t.setup[c.category]}</span>
          <div className={css.timeOptions}>{c.options.map((o) => option(o, formatTimeControl(o)))}
            {c.category === 'unlimited' && <button type="button" role="radio" aria-checked={custom} className={css.time} style={{ gridColumn: '2 / -1' }} onClick={() => { setCustom(true); onChange(value.initial ? value : { initial: 1200, increment: 10 }); }}>{t.setup.custom}</button>}</div>
        </div>
      ))}
      {custom && <div className={css.custom}>
        <Range label={t.setup.minutes} min={1} max={180} step={1} value={Math.max(1, Math.round(value.initial / 60))} format={(v) => `${v}`} onChange={(v) => onChange({ ...value, initial: v * 60 })} />
        <Range label={t.setup.increment} min={0} max={60} step={1} value={value.increment} format={(v) => `${v}`} onChange={(v) => onChange({ ...value, increment: v })} />
      </div>}
    </div>
  );
}
