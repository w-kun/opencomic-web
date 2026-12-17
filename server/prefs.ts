export const defaults = {
  theme: 'light', accent: 'blue', collapsed: false, view: 'grid', size: 240, sort: 'name', reverse: false,
  level: '3', bar: true, numbers: true, fadeCompleted: true, threshold: 300,
  width: 'auto', gap: '16', network: 'original', background: 'theme', limit: true,
  zoom: 1, preload: 5, autoNext: true, sidebar: true, locked: true, open: 'auto',
};
export type Settings = typeof defaults;
export type Preferences = { global: Settings; overrides: Record<string, Partial<Settings>> };
export const resolveSettings = (prefs: Preferences, crumbs: { id: string }[]): Settings =>
  Object.assign({}, prefs.global, ...crumbs.map(c => prefs.overrides[c.id]));

const choices: Partial<Record<keyof Settings, string[]>> = {
  theme: ['light','dark','system'], accent: ['blue','green','red','yellow'], view: ['grid','list'],
  sort: ['name','totalPages','mtimeMs','lastReadAt','random'], level: ['leaf','3','2','1','none'],
  network: ['original','lite','hd'], background: ['theme','gray','black'], open: ['auto','gallery','reader'],
};
export function validSettings(input: unknown): input is Partial<Settings> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  return Object.entries(input).every(([k,v]) => {
    const key = k as keyof Settings;
    if (!Object.hasOwn(defaults,key) || typeof v !== typeof defaults[key]) return false;
    if (choices[key]) return choices[key].includes(v);
    switch (key) {
      case 'width': return ['auto','fit','height','original'].includes(v) || measure(v,20,200);
      case 'gap': return measure(v,0,300);
      case 'size': return Number.isInteger(v) && v >= 160 && v <= 420;
      case 'threshold': return [0,100,300,500,1000].includes(v);
      case 'zoom': return v >= .2 && v <= 5;
      case 'preload': return Number.isInteger(v) && v >= 2 && v <= 10;
      default: return typeof v === 'boolean';
    }
  });
}
function measure(value: string, min: number, max: number) {
  const n = Number(value.replace('custom:', ''));
  return /^(custom:)?[0-9]{1,3}$/.test(value) && n >= min && n <= max;
}
