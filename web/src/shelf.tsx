import { useLayoutEffect, useRef, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { BookOpen, ArrowLeft, ArrowUpDown, Grid2X2, Heart, LogOut, RefreshCw, PanelLeft, Search, Shuffle, History, Settings, Library } from 'lucide-react';
import type { Card, FolderView } from '../../server/app.js';
import type { Kind } from '../../server/store.js';
import { api, bookUrl, folderUrl, pageUrl, thumbUrl, progressSaved } from './api.js';
import { ImageMenu, Menu, useImageMenu } from './image-menu.js';
import { Popover } from './popover.js';
import { Choice, GridSize, usePrefs, ViewSettings } from './preferences.js';
import { gridLayout, resolveSettings, showPageCount } from '../../server/prefs.js';
import { Gallery } from './gallery.js';

const positions = new Map<string,number>();
const icons = [Library, History, Heart, Settings];
const random = new Map<string,number>();
const collator = new Intl.Collator('zh', {numeric:true});
function rank(id: string) {
  if (!random.has(id)) random.set(id, Math.random());
  return random.get(id)!;
}
function pathLabel(card: Card) { return card.crumbs.map(c => c.name).join(' › '); }

type Section = 'all' | 'recent' | 'favorites' | 'settings';
interface Item { card: Card; kind: Kind }
const sections: [Section, string][] = [['all', '漫画库'], ['recent', '继续阅读'], ['favorites', '收藏夹'], ['settings','设置']];
const kindFor = (card: Card): Kind => card.children ? 'folder' : 'book';

export function Shelf({ id, mode, notify, logout }: {
  id: string; mode: ReactNode; notify: (message: string) => void; logout: () => void;
}) {
  const [view, setView] = useState<FolderView>();
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [section] = useState(() => new URLSearchParams(location.hash.split('?')[1]).get('section') ?? 'all');
  const { prefs, change } = usePrefs();
  const p = prefs.global;
  const shelf = useRef<HTMLElement>(null);
  const [bounds, setBounds] = useState({ viewport: innerWidth, available: innerWidth });
  useLayoutEffect(() => {
    const el = shelf.current!;
    function measure() {
      const css = getComputedStyle(el);
      const available = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      setBounds(old => old.viewport === innerWidth && old.available === available ? old : { viewport: innerWidth, available });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  const layout = gridLayout(bounds.viewport, bounds.available, p.sizes);
  const folderApi = '/folders/' + id + (section === 'recent' && p.showCompleted ? '?completed=1' : '');
  const [context, show] = useState<{item:Item; x:number; y:number}>();
  const ready = !!view;
  useLayoutEffect(() => {
    if (!ready) return;
    const key = view.card.id + section;
    document.title = pathLabel(view.card) + ' · OpenComic';
    const y = positions.get(key) ?? 0;
    const frame = requestAnimationFrame(() => window.scrollTo(0, y));
    return () => { cancelAnimationFrame(frame); positions.set(key, window.scrollY); };
  }, [ready, section]);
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
        await progressSaved;
        const data = await api<FolderView>(folderApi);
        if (!disposed) setView(data);
      } catch (err) {
        if (!disposed && !timer) setError((err as Error).message);
      }
    }
    void refresh();
    return () => { disposed = true; clearTimeout(timer); };
  }, [folderApi, scan]);

  async function refreshLibrary() {
    setScanning(true);
    try { await api('/scan', 'POST'); setScan(value => value + 1); }
    catch (err) { setScanning(false); notify((err as Error).message); }
  }

  async function favorite(item: Item) {
    const { card, kind } = item;
    try {
      await api('/favorites/' + card.id, 'PUT', { kind, enabled: !card.favorite });
      setView(await api<FolderView>(folderApi));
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
  const matches = items.filter(({ card }) => pathLabel(card).toLocaleLowerCase().includes(needle));
  const [recentSort, setRecentSort] = useState('recent');
  const sort = section === 'recent' ? recentSort : p.sort;
  matches.sort(({card:a},{card:b}) => {
    if (sort === 'recent') return b.lastReadAt - a.lastReadAt;
    if (sort === 'random') return rank(a.id) - rank(b.id);
    if (sort === 'totalPages' || sort === 'mtimeMs' || sort === 'lastReadAt') return a[sort] - b[sort];
    return collator.compare(a.name,b.name);
  });
  if (p.reverse) matches.reverse();
  const gallery = view && !view.card.children && view.card.pages > 0 && section === 'all';
  const resume = view?.resume;
  function href({card,kind}:Item) {
    const open = resolveSettings(prefs,card.crumbs).open;
    if (kind === 'folder' || (!card.children && section !== 'recent' &&
      (open === 'gallery' || (open === 'auto' && p.threshold && card.pages >= p.threshold)))) return folderUrl(card.id);
    return bookUrl(card.id);
  }
  const looseImages = section === 'all'
    ? view?.looseImages.filter(image => image.name.toLocaleLowerCase().includes(needle)) ?? [] : [];

  function refreshCover(target: string, revision: number) {
    function refresh(card: Card) { return card.id === target ? { ...card, revision } : card; }
    setView(current => current && ({
      ...current,
      card: refresh(current.card),
      resume: current.resume && refresh(current.resume),
      items: current.items.map(refresh),
      recent: current.recent.map(refresh),
      favorites: current.favorites.map(item => ({ ...item, card: refresh(item.card) })),
    }));
  }

  async function mutate(url:string, method:string, body?:object) {
    show(undefined);
    try {
      await api(url,method,body);
      setView(await api<FolderView>(folderApi));
    } catch (err) { notify((err as Error).message); }
  }
  function actions(item:Item) {
    const {card,kind} = item;
    const base = '/folders/' + card.id;
    const state = (read:boolean) => mutate(base + '/read-state','POST',{read,recursive:kind === 'folder'});
    return <>
      <a role="menuitem" href={folderUrl(card.id)}>以文件夹视图打开</a>
      {!!card.pages && <a role="menuitem" href={bookUrl(card.id)}>直接进入阅读器</a>}
      <a role="menuitem" href={href(item)} target="_blank" rel="noopener">新标签页打开</a>
      <Choice label="设为默认" value={prefs.overrides[card.id]?.open ?? 'inherit'}
        options={{inherit:'继承上级',auto:'自动',gallery:'始终文件夹视图',reader:'始终直接阅读'}}
        onChange={open => {
          if (open === 'inherit') {
            const {open:_, ...rest} = prefs.overrides[card.id];
            change(null,card.id);
            if (Object.keys(rest).length) change(rest,card.id);
          } else change({open},card.id);
          show(undefined);
        }}/>
      <hr/>
      <button role="menuitem" onClick={() => {show(undefined); void favorite(item);}}>{card.favorite?'取消收藏':'收藏'}</button>
      <button role="menuitem" onClick={() => state(true)}>标记为已读</button>
      <button role="menuitem" onClick={() => state(false)}>标记为未读 / 移除续读</button>
      <hr/>
      <a role="menuitem" href={folderUrl(card.id)} onClick={() => notify('右键选择任意图片，将其设为「'+card.name+'」的海报')}>更换海报 · 选择图片</a>
      <button role="menuitem" onClick={() => {
        if (confirm('删除「'+card.name+'」的 .tbn 海报？')) void mutate(base+'/cover','DELETE');
      }}>删除海报</button>
    </>;
  }
  return <div className={'library' + (p.collapsed?' collapsed':'')}>
    <nav className="rail">
      <button title="折叠导航" onClick={() => change({collapsed:!p.collapsed})}><PanelLeft/><strong>OpenComic</strong></button>
      {sections.map(([key,title],i) => {
        const Icon = icons[i];
        return <a key={key} title={title} aria-current={section===key} href={folderUrl('root')+(i?'?section='+key:'')}><Icon/><span>{title}</span></a>;
      })}
      <button title="退出登录" onClick={logout}><LogOut/><span>退出登录</span></button>
    </nav>
    <header className="topbar shelf-tools">
      <a className="icon-button" title="返回上级" href={folderUrl(view?.crumbs.at(-2)?.id ?? 'root')}><ArrowLeft/></a>
      <nav className="trail">{view?.crumbs.map(c => <a key={c.id} href={folderUrl(c.id)}>{c.name}</a>)}</nav>
      {gallery && <Popover label="网格大小" icon={<Grid2X2/>}><GridSize layout={layout}/></Popover>}
      {section === 'recent' && <label className="measure-row completed-toggle">显示已读完
        <input type="checkbox" role="switch" checked={p.showCompleted} onChange={() => change({showCompleted:!p.showCompleted})}/>
      </label>}
      {!gallery && section!=='settings' && <>
        <label className="search"><Search size={18}/><input type="search" placeholder="筛选当前列表" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
        <Popover label="排序" icon={<ArrowUpDown/>}>
          <Choice label="排序" options={{...(section==='recent'?{recent:'续读顺序'}:{}),name:'名称',totalPages:'页数',mtimeMs:'最后修改时间',lastReadAt:'最后阅读',random:'随机'}} value={sort} onChange={sort=>section==='recent'?setRecentSort(sort):change({sort})}/>
          <button className="control" onClick={()=>change({reverse:!p.reverse})}>{p.reverse?'倒序':'正序'} · 切换方向</button>
        </Popover>
        <button className="icon-button" title="随机挑选" disabled={!matches.length} onClick={()=>location.hash=href(matches[Math.floor(Math.random()*matches.length)])}><Shuffle/></button>
        <Popover label="视图选项" icon={<Grid2X2/>}><ViewSettings layout={layout} depth={view?.card.depth}/></Popover>
      </>}
      {view && !root && <button className="icon-button" title="收藏此文件夹" aria-pressed={view.card.favorite}
        onClick={()=>favorite({card:view.card,kind:'folder'})}><Heart fill={view.card.favorite?'currentColor':'none'}/></button>}
      <button className="icon-button" title="刷新漫画库" onClick={refreshLibrary} disabled={scanning}><RefreshCw className={scanning?'spin':''}/></button>
      {mode}
    </header>
    <main ref={shelf} className="shelf" style={{'--columns':layout.columns, '--poster-width':layout.size+'px'} as CSSProperties}>
      {error && <p role="alert" className="message">{error}</p>}
      {!view && !error && <p className="message">{scanning?'正在扫描漫画库…':'正在加载…'}</p>}
      {section==='settings' ? <section className="settings"><h1>外观与书架</h1><ViewSettings layout={layout} full/></section> : <>
      {view && gallery ? <>
        <div className="loose">{view.card.pages} 张图片
          <a className="primary" href={bookUrl(view.card.id,0)}>从第 1 页阅读</a>
          {resume && <a href={bookUrl(resume.id)+'?gallery=1'}>继续阅读（第 {resume.progress!.page+1} 页）</a>}
        </div>
        <Gallery size={layout.size} columns={layout.columns} id={view.card.id} count={view.card.pages} open={imageMenu.open}/>
      </> : <>
      {resume && !root && section==='all' && <a className="resume" href={bookUrl(resume.id)}>
        <img loading="lazy" decoding="async" src={thumbUrl(resume.id,resume.revision)} alt=""/><div><strong>继续阅读 · {resume.progress!.page+1} / {resume.pages}</strong><p>{pathLabel(resume)}</p></div>
      </a>}
      {view && section==='all' && view.card.pages>0 && <div className="loose"><a className="primary" href={bookUrl(view.card.id)+'?gallery=1'}>阅读本目录 · {view.card.pages} 页</a></div>}
      {view && !matches.length && !looseImages.length && <p className="message">暂无内容</p>}
      <div className={'grid-wall '+p.view+'-wall'}>
        {matches.map(item => <Poster key={item.kind+item.card.id} item={item} href={href(item)} recent={section==='recent'}
          onMenu={event=>{if (!event.shiftKey) {event.preventDefault();show({item,x:event.clientX,y:event.clientY});}}}
          onFavorite={()=>void favorite(item)}/>)}
        {view && looseImages.map(image => <article className="poster loose-image-card" key={image.index}>
          <a href={bookUrl(view.card.id, image.index)} title={image.name} onContextMenu={event => imageMenu.open(event, image.index)}>
            <div className="poster-image">
              <img loading="lazy" decoding="async" src={pageUrl(view.card.id, image.index, 'thumb')} alt="" />
            </div>
            <div className="poster-copy"><h2>{image.name}</h2></div>
          </a>
        </article>)}
      </div>
      </>}</>}
    </main>
    {context && <Menu label="书架操作" position={context} close={()=>show(undefined)}>{actions(context.item)}</Menu>}
    {view && imageMenu.position && <ImageMenu book={view.card.id} position={imageMenu.position}
      targets={view.targets} close={imageMenu.close} notify={notify} updated={refreshCover} />}
  </div>;
}

function Poster({ item, href, recent, onMenu, onFavorite }: { item: Item; href:string; recent:boolean; onMenu:React.MouseEventHandler; onFavorite: () => void }) {
  const { card, kind } = item;
  const {prefs:{global:p}} = usePrefs();
  const visible = showPageCount(p, card);
  const total = kind === 'book' ? card.pages : card.totalPages;
  const read = kind === 'book' ? (card.progress?.page ?? -1)+1 : card.readPages;
  const [missing, setMissing] = useState(false);
  useEffect(() => { setMissing(false); }, [card.revision]);
  return <article className={'poster'+(p.fadeCompleted && read===total?' completed':'')} onContextMenu={onMenu}>
    <a href={href} title={pathLabel(card)}>
      <div className="poster-image">
        {missing ? <BookOpen size={36}/> : <img loading="lazy" decoding="async" src={thumbUrl(card.id,card.revision)} alt="" onError={()=>setMissing(true)}/>}
        {visible && <span className="counter">{read} / {total}</span>}
        {p.bar && read>0 && <div className="progress-line"><i style={{width:read/total*100+'%'}}/></div>}
      </div>
      <div className="poster-copy"><h2>{card.name}</h2>
        {recent && <p>{card.crumbs.slice(1,-1).map(c=>c.name).join(' › ') || '漫画库'}</p>}</div>
    </a>
    <button className="poster-favorite" aria-label={card.favorite ? '取消收藏 ' + card.name : '收藏 ' + card.name}
      aria-pressed={card.favorite} onClick={onFavorite}><Heart size={17} fill={card.favorite ? 'currentColor' : 'none'} /></button>
  </article>;
}
