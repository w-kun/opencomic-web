import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { defaults, validSettings, type Preferences, type Settings } from '../../server/prefs.js';
import { api } from './api.js';

function legacy() {
  const patch: Partial<Settings> = {};
  for (const [key, old] of Object.entries({ theme:'theme', size:'grid-size', gap:'page-gap', width:'width', network:'network' })) {
    const value = localStorage.getItem('opencomic.' + old);
    if (!value) continue;
    const field = { [key]: key === 'size' ? Math.max(160, Math.min(420, Number(value))) : value };
    if (validSettings(field)) Object.assign(patch, field);
  }
  return patch;
}

export function useSync(user: string | null | undefined, notify: (message: string) => void) {
  const [prefs, set] = useState<Preferences>({ global: defaults, overrides: {} });
  const [ready, loaded] = useState(false);
  const queue = useRef(Promise.resolve());
  const version = useRef(0);
  useEffect(() => {
    if (!user) { loaded(false); return; }
    let live = true;
    async function sync() {
      const before = version.current;
      try {
        await queue.current;
        let data = await api<Preferences>('/prefs');
        if (!data.global) {
          const migrated = legacy();
          data = Object.keys(migrated).length
            ? await api<Preferences>('/prefs','PUT',{ global: migrated })
            : { global: defaults, overrides: {} };
        }
        if (live && version.current === before) { set(data); loaded(true); }
      } catch (err) { if (live) notify((err as Error).message); }
    }
    void sync();
    window.addEventListener('focus', sync);
    const timer = setInterval(() => { if (!document.hidden) void sync(); }, 30000);
    return () => { live = false; clearInterval(timer); window.removeEventListener('focus', sync); };
  }, [user]);

  function change(patch: Partial<Settings> | null, id = '') {
    const seq = ++version.current;
    set(old => {
      if (!id) return { ...old, global: { ...old.global, ...patch } };
      const overrides = { ...old.overrides };
      if (patch) overrides[id] = { ...overrides[id], ...patch };
      else delete overrides[id];
      return { ...old, overrides };
    });
    queue.current = queue.current.then(async () => {
      const saved = await api<Preferences>('/prefs','PUT',id ? { overrides: { [id]: patch } } : { global: patch }, true);
      if (version.current === seq) set(saved);
    }).catch(err => notify('偏好保存失败 · ' + err.message));
  }
  return { prefs, change, ready };
}
export const Context = createContext<ReturnType<typeof useSync>>(null!);
export const usePrefs = () => useContext(Context);

export function Choice({ label, value, options, onChange }: {
  label: string; value: string | number; options: Record<string,string>; onChange: (value: string) => void;
}) {
  return <label className="measure-row">{label}
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {Object.entries(options).map(([key,text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </label>;
}
export function ViewSettings({ full = false }) {
  const { prefs: { global: p }, change } = usePrefs();
  return <>
    {full && <>
      <Choice label="主题" value={p.theme} options={{ light:'浅色', dark:'深色', system:'跟随系统' }} onChange={theme => change({theme})}/>
      <Choice label="强调色" value={p.accent} options={{ blue:'蓝', green:'绿', red:'红', yellow:'黄' }} onChange={accent => change({accent})}/>
      <Choice label="大图集自动进入文件夹视图" value={p.threshold} options={{0:'关闭',100:'100 张',300:'300 张',500:'500 张',1000:'1000 张'}} onChange={v => change({threshold:+v})}/>
    </>}
    <Choice label="书架视图" value={p.view} options={{grid:'网格视图',list:'列表视图'}} onChange={view => change({view})}/>
    <label>封面尺寸 · {p.size}px <button onClick={() => change({size:240})}>重置</button>
      <input type="range" min="160" max="420" step="10" value={p.size} onChange={e => change({size:+e.target.value})}/>
    </label>
    <Choice label="页数显示层级" value={p.level} options={{leaf:'仅具体单本',3:'从第 3 层起显示（推荐）',2:'从第 2 层起显示',1:'所有层级全部显示',none:'全部隐藏'}} onChange={level => change({level})}/>
    {([['bar','显示底部进度条'],['numbers','显示页码数字'],['fadeCompleted','已读完淡化']] as const).map(([key,label]) =>
      <label className="measure-row" key={key}>{label}<input type="checkbox" checked={p[key]} onChange={() => change({[key]:!p[key]})}/></label>)}
  </>;
}
