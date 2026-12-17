import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Popover } from './popover.js';

const percentages = ['40', '50', '55', '60', '65', '70', '75', '80', '85', '90', '95', '100'];
const widthOptions = [['auto','自动（按设备）'], ['height','适应屏高'], ['fit', '适应屏宽'], ...percentages.map(value => [value, value + '%']), ['original', '原宽']];
const gapOptions = ['0', '8', '16', '24', '30', '70', '100', '150'].map(value => [value, value + 'px']);

import { Choice, usePrefs } from './preferences.js';
import { resolveSettings, type Settings } from '../../server/prefs.js';

export function ReaderSettings({ crumbs, scope, select }: {
  crumbs: {id:string;name:string}[]; scope:string; select:(id:string)=>void;
}) {
  const {prefs,change} = usePrefs();
  const end = crumbs.findIndex(c=>c.id===scope);
  const p = resolveSettings(prefs,crumbs.slice(0,end+1));
  const update = (patch:Partial<Settings>) => change(patch,scope);
  const sources = crumbs.filter(c => Object.keys(prefs.overrides[c.id] ?? {}).some(key => key !== 'open'));
  function restoreReader() {
    const open = prefs.overrides[scope]?.open;
    change(null, scope);
    if (open) change({ open }, scope);
  }
  return <Popover label="阅读设置" icon={<SlidersHorizontal/>}>
    <h2>阅读设置</h2>
    <Choice label="应用范围" value={scope} options={{'':'全局默认',...Object.fromEntries(crumbs.map((c,i)=>[c.id,(i===crumbs.length-1?'仅当前作品 · ':'目录 · ')+c.name]))}} onChange={select}/>
    <small>{sources.length?'已覆盖 · '+sources.map(c=>c.name).join(' › '):'继承全局默认'}</small>
    {sources.some(c => c.id === scope) && <button className="control" onClick={restoreReader}>恢复继承全局 / 上级目录</button>}
    <Measure key={'width'+scope} label="页面比例" options={widthOptions} value={p.width} min={20} max={200} suffix="%" fallback="100" onChange={width=>update({width,zoom:1})}/>
    <Measure key={'gap'+scope} label="页间隔" options={gapOptions} value={p.gap} min={0} max={300} suffix="px" fallback="16" onChange={gap=>update({gap})}/>
    <Choice label="清晰度" value={p.network} options={{original:'原图',hd:'高清适屏 2400px Lanczos3',lite:'弱网省流 1600px Lanczos3'}} onChange={network=>update({network})}/>
    <Choice label="阅读背景" value={p.background} options={{theme:'跟随主题',gray:'浅灰',black:'纯黑'}} onChange={background=>update({background})}/>
    <label>预加载 · {p.preload} 页<input type="range" min="2" max="10" value={p.preload} onChange={e=>update({preload:+e.target.value})}/></label>
    <label className="measure-row">不放大超过原图尺寸<input type="checkbox" role="switch" checked={p.limit} onChange={()=>update({limit:!p.limit})}/></label>
    <label className="measure-row">滚动自动切话 · 1 秒<input type="checkbox" role="switch" checked={p.autoNext} onChange={()=>update({autoNext:!p.autoNext})}/></label>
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
