const bands = ['mobile', 'tablet', 'laptop', 'desktop', 'xlarge'] as const;
type Band = typeof bands[number];
type Sizes = Partial<Record<Band, number | 'auto'>>;

export const defaults = {
  theme: 'light', accent: 'blue', collapsed: false, view: 'grid', size: 240, sizes: {} as Sizes, sort: 'name', reverse: false,
  level: 'depth', depth: 3, showCompleted: false, bar: true, numbers: true, fadeCompleted: true, threshold: 300,
  width: 'auto', gap: '16', network: 'original', background: 'theme', limit: true,
  zoom: 1, preload: 5, autoNext: true, sidebar: true, locked: true, open: 'auto',
};
export type Settings = typeof defaults;
export type Preferences = { global: Settings; overrides: Record<string, Partial<Settings>> };
export const resolveSettings = (prefs: Preferences, crumbs: { id: string }[]): Settings =>
  Object.assign({}, prefs.global, ...crumbs.map(c => prefs.overrides[c.id]));

const choices: Partial<Record<keyof Settings, string[]>> = {
  theme: ['light','dark','system'], accent: ['blue','green','red','yellow'], view: ['grid','list'],
  sort: ['name','totalPages','mtimeMs','lastReadAt','random'], level: ['leaf','depth','all','none'],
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
      case 'depth': return Number.isInteger(v) && v >= 1 && v <= 10;
      case 'sizes': return !!v && !Array.isArray(v) && Object.entries(v).every(([band, size]) =>
        bands.includes(band as Band) && (size === 'auto' || (typeof size === 'number' && Number.isInteger(size) && size >= 160 && size <= 420)));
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

export function normalizePrefs(saved: Preferences): Preferences {
  const global = { ...defaults, ...saved.global };
  const old = /^(depth)?([1-9]|10)$/.exec(global.level);
  if (old) {
    global.depth = Number(old[2]);
    global.level = old[0] === '1' ? 'all' : 'depth';
  }
  return { global, overrides: saved.overrides ?? {} };
}

export function showPageCount(p: Settings, card: { depth: number; children: number }) {
  return p.numbers && (p.level === 'all' || (p.level === 'leaf' && !card.children)
    || (p.level === 'depth' && card.depth >= p.depth));
}

// Old single-size preferences remain available without imposing them on every screen.
export function mergeGlobal(current: Settings, patch: Partial<Settings>) {
  return { ...current, ...patch, sizes: { ...current.sizes, ...patch.sizes } };
}

export function gridLayout(viewport: number, available: number, sizes: Sizes) {
  const band: Band = viewport >= 2300 ? 'xlarge' : viewport >= 1800 ? 'desktop'
    : viewport >= 1100 ? 'laptop' : viewport >= 640 ? 'tablet' : 'mobile';
  const manual = sizes[band] ?? 'auto';
  const gap = band === 'mobile' ? 10 : 12;
  const width = Math.max(1, Math.floor(available));
  if (manual !== 'auto') {
    const columns = Math.max(1, Math.floor((width + gap) / (manual + gap)));
    return { band, manual, columns, size: Math.min(width, manual) };
  }
  if (band === 'mobile') return { band, manual, columns: 2, size: Math.max(1, Math.floor((width-gap)/2)) };
  // Fit as many comfortable cards as possible, then distribute excess space between them.
  const [minimum, maximum] = {
    tablet: [170, 195], laptop: [200, 215], desktop: [235, 250], xlarge: [290, 310],
  }[band];
  const columns = Math.max(1, Math.floor((width + gap) / (minimum + gap)));
  const size = Math.min(maximum, Math.floor((width + gap) / columns - gap));
  return { band, manual, columns, size };
}
