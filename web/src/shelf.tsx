import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { BookOpen, ChevronRight, Folder, Grid2X2, Heart, LogOut, RefreshCw, Search } from 'lucide-react';
import type { Card, FolderView } from '../../server/app.js';
import type { Kind } from '../../server/store.js';
import { api, bookUrl, folderUrl, thumbUrl } from './api.js';
import { usePreference } from './main.js';

type Section = 'all' | 'recent' | 'favorites';
interface Item { card: Card; kind: Kind }
const sections: [Section, string][] = [['all', '全部漫画'], ['recent', '继续阅读'], ['favorites', '收藏夹']];
const kindFor = (card: Card): Kind => card.children ? 'folder' : 'book';

export function Shelf({ id, mode, notify, logout }: {
  id: string; mode: ReactNode; notify: (message: string) => void; logout: () => void;
}) {
  const [view, setView] = useState<FolderView>();
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [section, setSection] = useState<Section>('all');
  const [density, setDensity] = usePreference('density', 'regular');
  const [scan, setScan] = useState(0);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    let disposed = false;
    let timer: number;
    async function refresh() {
      try {
        const status = await api<{ running: boolean; error: string | null }>('/scan/status');
        if (disposed) return;
        setScanning(status.running);
        if (status.error) setError(status.error);
        else setError('');
        if (status.running) timer = window.setTimeout(() => { void refresh(); }, 650);
        const data = await api<FolderView>('/folders/' + id);
        if (!disposed) setView(data);
      } catch (err) {
        if (!disposed && !timer) setError((err as Error).message);
      }
    }
    window.scrollTo(0, 0);
    void refresh();
    return () => { disposed = true; clearTimeout(timer); };
  }, [id, scan]);

  async function refreshLibrary() {
    setScanning(true);
    try { await api('/scan', 'POST'); setScan(value => value + 1); }
    catch (err) { setScanning(false); notify((err as Error).message); }
  }

  async function favorite(item: Item) {
    const { card, kind } = item;
    try {
      await api('/favorites/' + card.id, 'PUT', { kind, enabled: !card.favorite });
      setView(await api<FolderView>('/folders/' + id));
      notify(card.favorite ? '已取消收藏' : '已收藏');
    } catch (err) { notify((err as Error).message); }
  }

  const root = view?.crumbs.length === 1;
  let items: Item[] = [];
  if (view) {
    if (section === 'recent') items = view.recent.map(card => ({ card, kind: 'book' }));
    else if (section === 'favorites') items = view.favorites;
    else items = view.items.map(card => ({ card, kind: kindFor(card) }));
  }
  const needle = filter.trim().toLocaleLowerCase();
  const matches = items.filter(({ card }) => card.name.toLocaleLowerCase().includes(needle));
  const cardWidth = ({ compact: '112px', regular: '152px', large: '205px' } as Record<string, string>)[density] ?? '152px';

  return <>
    <header className="topbar">
      <a className="brand" href="#/folder/root"><BookOpen /> <span>OpenComic Web</span></a>
      <div className="toolbar-actions">
        <label className="control"><Grid2X2 size={17} /><select aria-label="封面大小" value={density} onChange={e => setDensity(e.target.value)}>
          <option value="compact">小封面</option><option value="regular">中封面</option><option value="large">大封面</option>
        </select></label>
        <button className="icon-button" title="刷新漫画库" aria-label="刷新漫画库" onClick={() => void refreshLibrary()} disabled={scanning}>
          <RefreshCw className={scanning ? 'spin' : ''} />
        </button>
        {mode}
        <button className="icon-button" title="退出登录" aria-label="退出登录" onClick={logout}><LogOut /></button>
      </div>
    </header>
    <main className="shelf">
      <div className="shelf-nav">
        <nav className="crumbs" aria-label="目录路径">
          {view?.crumbs.map((crumb, index) => <span key={crumb.id}>
            {index > 0 && <ChevronRight size={15} />}
            {index === view.crumbs.length - 1 ? <strong>{crumb.name}</strong> : <a href={folderUrl(crumb.id)}>{crumb.name}</a>}
          </span>)}
        </nav>
        <label className="search"><Search size={18} /><input type="search" aria-label="筛选当前列表" placeholder="筛选当前列表" value={filter} onChange={event => setFilter(event.target.value)} /></label>
      </div>
      {error && <p role="alert" className="message">{error}</p>}
      {!view && !error && <p className="message">{scanning ? '正在扫描漫画库…' : '正在加载…'}</p>}
      {root && <nav className="tabs" aria-label="书架视图">{sections.map(([value, title]) =>
        <button key={value} aria-pressed={section === value} onClick={() => setSection(value)}>{title}</button>)}</nav>}
      {view && section === 'all' && view.card.pages > 0 && <div className="loose">
        <a className="primary" href={bookUrl(view.card.id)}><BookOpen size={17} />阅读本目录 · {view.card.pages} 页</a>
      </div>}
      {view && !root && <button className="folder-favorite" aria-pressed={view.card.favorite}
        onClick={() => void favorite({ card: view.card, kind: 'folder' })}><Heart size={17} fill={view.card.favorite ? 'currentColor' : 'none'} />{view.card.favorite ? '已收藏此文件夹' : '收藏此文件夹'}</button>}
      {view && !matches.length && !(section === 'all' && view.card.pages && !needle) &&
        <p className="message">{needle ? '没有匹配的漫画或目录' : section === 'recent' ? '还没有阅读记录' : section === 'favorites' ? '还没有收藏' : '这里还没有漫画'}</p>}
      <div className="grid-wall" style={{ '--poster-width': cardWidth } as CSSProperties}>
        {matches.map(item => <Poster key={item.kind + item.card.id} item={item} onFavorite={() => void favorite(item)} />)}
      </div>
    </main>
  </>;
}

function Poster({ item, onFavorite }: { item: Item; onFavorite: () => void }) {
  const { card, kind } = item;
  const [missing, setMissing] = useState(false);
  useEffect(() => { setMissing(false); }, [card.revision]);
  return <article className="poster">
    <a href={kind === 'folder' ? folderUrl(card.id) : bookUrl(card.id)} title={card.name}>
      <div className="poster-image">
        {missing ? <BookOpen size={36} /> : <img src={thumbUrl(card.id, card.revision)} alt="" loading="lazy" onError={() => setMissing(true)} />}
        {kind === 'folder' && <span className="folder-mark"><Folder size={16} /></span>}
        {card.progress && !!card.pages && <div className="progress-line"><i style={{ width: Math.min(100, (card.progress.page + 1) / card.pages * 100) + '%' }} /></div>}
      </div>
      <div className="poster-copy"><h2>{card.name}</h2><p>{[
        card.children ? card.children + ' 个子目录' : '',
        card.pages ? card.pages + ' 页' : '',
      ].filter(Boolean).join(' · ')}</p></div>
    </a>
    <button className="poster-favorite" aria-label={card.favorite ? '取消收藏 ' + card.name : '收藏 ' + card.name}
      aria-pressed={card.favorite} onClick={onFavorite}><Heart size={17} fill={card.favorite ? 'currentColor' : 'none'} /></button>
  </article>;
}
