import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { BookOpen, ChevronRight, Folder, Grid2X2, Heart, Image, LogOut, RefreshCw, RotateCcw, Search } from 'lucide-react';
import type { Card, FolderView } from '../../server/app.js';
import type { Kind } from '../../server/store.js';
import { api, bookUrl, folderUrl, pageUrl, thumbUrl } from './api.js';
import { ImageMenu, useImageMenu } from './image-menu.js';
import { Popover } from './popover.js';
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
  const [density, setDensity] = usePreference('grid-size', '180');
  const [scan, setScan] = useState(0);
  const [scanning, setScanning] = useState(false);
  const imageMenu = useImageMenu();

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
  const looseImages = section === 'all'
    ? view?.looseImages.filter(image => image.name.toLocaleLowerCase().includes(needle)) ?? [] : [];

  function refreshCover(target: string, revision: number) {
    function refresh(card: Card) { return card.id === target ? { ...card, revision } : card; }
    setView(current => current && ({
      ...current,
      card: refresh(current.card),
      items: current.items.map(refresh),
      recent: current.recent.map(refresh),
      favorites: current.favorites.map(item => ({ ...item, card: refresh(item.card) })),
    }));
  }

  return <>
    <header className="topbar">
      <a className="brand" href="#/folder/root"><BookOpen /> <span>OpenComic Web</span></a>
      <div className="toolbar-actions">
        <Popover label="网格视图" icon={<Grid2X2 />}>
          <div className="grid-size-heading">
            <label htmlFor="grid-size">网格大小</label>
            <button className="icon-button" aria-label="重置网格大小" title="重置网格大小" onClick={() => setDensity('180')}><RotateCcw /></button>
            <output htmlFor="grid-size">{density}</output>
          </div>
          <input id="grid-size" type="range" min={100} max={360} step={10} value={density} onChange={event => setDensity(event.target.value)} />
        </Popover>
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
      {view && !matches.length && !looseImages.length && !(section === 'all' && view.card.pages && !needle) &&
        <p className="message">{needle ? '没有匹配的漫画或目录' : section === 'recent' ? '还没有阅读记录' : section === 'favorites' ? '还没有收藏' : '这里还没有漫画'}</p>}
      <div className="grid-wall" style={{ '--poster-width': density + 'px' } as CSSProperties}>
        {matches.map(item => <Poster key={item.kind + item.card.id} item={item} onFavorite={() => void favorite(item)} />)}
        {view && looseImages.map(image => <article className="poster loose-image-card" key={image.index}>
          <a href={bookUrl(view.card.id, image.index)} title={image.name} onContextMenu={event => imageMenu.open(event, image.index)}>
            <div className="poster-image">
              <img src={pageUrl(view.card.id, image.index, 'thumb')} alt="" loading="lazy" />
              <span className="folder-mark" title="图片" aria-label="图片"><Image size={16} /></span>
            </div>
            <div className="poster-copy"><h2>{image.name}</h2></div>
          </a>
        </article>)}
      </div>
    </main>
    {view && imageMenu.position && <ImageMenu book={view.card.id} position={imageMenu.position}
      targets={view.targets} close={imageMenu.close} notify={notify} updated={refreshCover} />}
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
