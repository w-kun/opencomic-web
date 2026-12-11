import { useState } from 'react';
import { SlidersHorizontal, Wifi } from 'lucide-react';
import { Popover } from './popover.js';

const percentages = ['40', '50', '55', '60', '65', '70', '75', '80', '85', '90', '95', '100'];
const widthOptions = [['fit', '适应屏宽'], ...percentages.map(value => [value, value + '%']), ['original', '原宽']];
const gapOptions = ['0', '16', '30', '70', '100', '150'].map(value => [value, value + 'px']);

export function ReaderSettings({ width, gap, lite, onWidth, onGap, onLite }: {
  width: string; gap: string; lite: boolean;
  onWidth: (value: string) => void; onGap: (value: string) => void; onLite: () => void;
}) {
  return <Popover label="阅读设置" icon={<SlidersHorizontal />}>
    <h2>阅读设置</h2>
    <Measure label="页面比例" options={widthOptions} value={width} min={20} max={200} suffix="%" fallback="100" onChange={onWidth} />
    <Measure label="页间隔" options={gapOptions} value={gap} min={0} max={300} suffix="px" fallback="30" onChange={onGap} />
    <button className="control lite" aria-pressed={lite} onClick={onLite}><Wifi size={17} /> 弱网省流</button>
  </Popover>;
}

function Measure({ label, options, value, min, max, suffix, fallback, onChange }: {
  label: string; options: string[][]; value: string; min: number; max: number;
  suffix: string; fallback: string; onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const custom = editing || value.startsWith('custom:');
  const amount = value.replace('custom:', '');
  return <div className="measure">
    <label className="measure-row">{label}
      <select aria-label={label} value={custom ? 'custom' : value} onChange={event => {
        if (event.target.value === 'custom') {
          setDraft(/^\d+$/.test(amount) ? amount : fallback);
          setEditing(true);
        } else {
          setEditing(false);
          onChange(event.target.value);
        }
      }}>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        <option value="custom">自定义{value.startsWith('custom:') ? ' · ' + amount + suffix : ''}</option>
      </select>
    </label>
    {custom && <form className="measure-row" onSubmit={event => {
      event.preventDefault();
      const input = new FormData(event.currentTarget).get('value');
      onChange('custom:' + Number(input));
      setEditing(false);
    }}>
      <label><input name="value" type="number" min={min} max={max} step={1}
        aria-label={'自定义' + label} required value={editing ? draft : amount}
        onChange={event => { setDraft(event.target.value); setEditing(true); }} /> {suffix}</label>
      <button className="control" type="submit">应用</button>
    </form>}
  </div>;
}
