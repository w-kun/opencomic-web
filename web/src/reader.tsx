import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Heart, ImagePlus, PanelLeft, SkipBack, SkipForward, ChevronLeft, ChevronRight, Minus, Plus, Maximize, Minimize, Pin, RotateCcw } from 'lucide-react';
import type { BookView } from '../../server/app.js';
import { api, bookUrl, folderUrl, pageUrl, saveProgress } from './api.js';
import { ImageMenu, setImageCover, useImageMenu } from './image-menu.js';
import { ReaderSettings } from './reader-settings.js';
import { usePrefs } from './preferences.js';
import { resolveSettings } from '../../server/prefs.js';

const focusPoint = () => Math.max(50, window.innerHeight * 0.43);

function PageNumber({ active, total, jump }: { active: number; total: number; jump: (index: number) => void }) {
  const [editing, setEditing] = useState(false);
  if (!editing) return <button className="page-number" title="点击跳页" onClick={() => setEditing(true)}>
    {active + 1} / {total}
  </button>;
  return <input className="page-input" aria-label="直达页码" type="number" inputMode="numeric"
    min={1} max={total} required defaultValue={active + 1} autoFocus onFocus={e => e.target.select()}
    onBlur={() => setEditing(false)} onKeyDown={e => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') {
        if (!e.currentTarget.reportValidity()) return;
        jump(e.currentTarget.valueAsNumber - 1);
      }
      setEditing(false);
    }} />;
}

export function Reader({ id, page, mode, notify }: { id: string; page?: number; mode: ReactNode; notify: (message: string) => void }) {
  const [book, setBook] = useState<BookView>();
  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    api<BookView>('/books/' + id).then(value => { if (!disposed) setBook(value); }).catch(err => { if (!disposed) setError(err.message); });
    return () => { disposed = true; };
  }, [id]);
  useEffect(() => () => {
    if (document.fullscreenElement && !location.hash.startsWith('#/book/')) void document.exitFullscreen();
  }, []);
  if (!book) return <main className="message"><a href="#/folder/root">返回书架</a><p>{error || '正在打开漫画…'}</p></main>;
  return <Pages initial={book} page={page} mode={mode} notify={notify} />;
}

function Pages({ initial, page, mode, notify }: { initial: BookView; page?: number; mode: ReactNode; notify: (message: string) => void }) {
  const [book, setBook] = useState(initial);
  const {prefs,change} = usePrefs();
  const crumbs = book.card.crumbs;
  const p = resolveSettings(prefs, crumbs);
  const [scope,select] = useState(crumbs.findLast(c => Object.keys(prefs.overrides[c.id] ?? {}).some(key => key !== 'open'))?.id ?? '');
  const [wide,resize] = useState(innerWidth >= 1024);
  const [full,setFull] = useState(!!document.fullscreenElement);
  const [edge,setEdge] = useState('');
  const [pending,setPending] = useState('');
  const [mobileSide,toggle] = useState(false);
  const sidebar = full ? edge === 'left' : wide ? p.sidebar : mobileSide;
  const width = p.width === 'auto' ? wide ? 'height' : 'fit' : p.width;
  const gap = p.gap;
  const thumbs = useRef<HTMLDivElement>(null);
  const zoom = (n:number) => change({zoom:Math.max(.2,Math.min(5,n))},scope);
  const total = book.card.pages;
  const id = book.card.id;
  const requested = page !== undefined && page < total ? page : undefined;
  const start = Math.min(total - 1, Math.max(0, requested ?? initial.card.progress?.page ?? 0));
  const [active, setActive] = useState(start);
  const [hidden, setHidden] = useState(false);
  const [menu, setMenu] = useState(false);
  const imageMenu = useImageMenu();
  const [coverBusy, setCoverBusy] = useState(false);
  const stack = useRef<HTMLDivElement>(null);
  const current = useRef({ page: start, offset: requested !== undefined ? 0 : initial.card.progress?.offset ?? 0 });
  const restoring = useRef<{ page: number; offset: number } | null>(requested !== undefined || initial.card.progress ? current.current : null);
  const saveTimer = useRef<number>(undefined);
  const dirty = useRef(false);
  const visited = useRef(false);

  const lastY = useRef(0);
  const favoriteBusy = useRef(false);

  function save() {
    if (!dirty.current) return;
    dirty.current = false;
    const snapshot = { ...current.current };
    void saveProgress(id,snapshot).catch(() => { dirty.current = true; notify('进度保存失败'); });
  }

  function align(index: number, offset: number, smooth = false) {
    const element = stack.current?.children[index] as HTMLElement | undefined;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    const compensation = offset === 0 ? (document.fullscreenElement ? 0 : 48) : focusPoint();
    window.scrollTo({top:Math.max(0, window.scrollY + bounds.top + bounds.height * offset - compensation),behavior:smooth?'smooth':'instant'});
    lastY.current = window.scrollY;
  }

  useLayoutEffect(() => {
    align(current.current.page, current.current.offset);
  }, [width, gap, p.zoom, p.limit, full, sidebar]);

  useLayoutEffect(() => {
    const rail = thumbs.current;
    if (rail) rail.scrollTop = active * 134 - (rail.clientHeight - 134)/2;
  }, [active,sidebar]);

  function jump(page:number, smooth=false) {
    const target = Math.max(0,Math.min(total-1,page));
    current.current = {page:target,offset:0};
    restoring.current = null;
    setActive(target);
    align(target,0,smooth);
    dirty.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(save,500);
  }
  useEffect(() => {
    document.title = crumbs.map(c=>c.name).join(' › ');
    function screen() { setFull(!!document.fullscreenElement); setEdge(''); }
    function move(e:PointerEvent) {
      if (!document.fullscreenElement) return;
      setEdge(old=>e.clientY<8?'top':e.clientX<8?'left':old==='top' && e.clientY<55 || old==='left' && e.clientX<192 ? old : '');
    }
    function size() { resize(innerWidth>=1024); }
    document.addEventListener('fullscreenchange',screen);
    window.addEventListener('pointermove',move);
    window.addEventListener('resize',size);
    return () => {
      document.removeEventListener('fullscreenchange',screen);
      window.removeEventListener('pointermove',move);
      window.removeEventListener('resize',size);
    };
  },[]);

  useEffect(() => {
    let timer = 0;
    let direction = 0;
    function cancel() { clearTimeout(timer); timer=0; setPending(''); }
    function wheel(e:WheelEvent) {
      if (!e.deltaY) return;
      if (e.ctrlKey) { e.preventDefault(); cancel(); zoom(p.zoom*Math.exp(-e.deltaY*.0015)); return; }
      if (e.target instanceof Element && e.target.closest('.reader-sidebar,.popover-panel,.image-menu,input')) return;
      if (e.altKey) { e.preventDefault(); cancel(); jump(current.current.page+Math.sign(e.deltaY)); return; }
      const next = e.deltaY>0;
      const sibling = next ? book.next : book.previous;
      const boundary = next ? scrollY+innerHeight>=document.documentElement.scrollHeight-2 : scrollY<=1;
      if (!p.autoNext || !boundary || !sibling) { cancel(); return; }
      if (timer) {
        if (direction !== Math.sign(e.deltaY)) cancel();
        return;
      }
      direction = Math.sign(e.deltaY);
      setPending((next?'下一本':'上一本')+' · '+sibling.name);
      timer = window.setTimeout(()=>{ save(); location.hash=bookUrl(sibling.id); },1000);
    }
    window.addEventListener('pointerdown',cancel);
    window.addEventListener('keydown',cancel);
    window.addEventListener('wheel',wheel,{passive:false});
    return () => {
      cancel();
      window.removeEventListener('pointerdown',cancel);
      window.removeEventListener('keydown',cancel);
      window.removeEventListener('wheel',wheel);
    };
  },[p.zoom,p.autoNext,scope,book]);

  useEffect(() => {
    if (!menu) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest('.cover-action.open')) setMenu(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menu]);

  useEffect(() => {
    let frame = 0;
    function measure() {
      frame = 0;
      const pages = stack.current?.children;
      const y = window.scrollY;
      if (!pages?.length || restoring.current || y === lastY.current) return;
      const point = y < 4 ? 48 : focusPoint();
      let low = 0;
      let high = pages.length - 1;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (pages[middle].getBoundingClientRect().bottom > point) high = middle;
        else low = middle + 1;
      }
      const rect = pages[low].getBoundingClientRect();
      current.current = { page: low, offset: Math.max(0, Math.min(1, (point - rect.top) / rect.height)) };
      setActive(low);
      if (Math.abs(y - lastY.current) > 3 || y < 50) setHidden(y > 80 && y > lastY.current);
      lastY.current = y;
      dirty.current = true;
      clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(save, 500);
    }
    function onScroll() { if (!frame) frame = requestAnimationFrame(measure); }
    function showToolbar(event: PointerEvent) { if (event.clientY < 60) setHidden(false); }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') { setMenu(false); setHidden(false); return; }
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey
        || (event.target instanceof HTMLElement && event.target.closest('input,select,button,a,[contenteditable]'))) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const direction = event.key === 'ArrowRight' ? 1 : -1;
        jump(current.current.page+direction);
      }
    }
    function onVisibility() { if (document.visibilityState === 'hidden') save(); }
    function stopRestoring() { restoring.current = null; }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', showToolbar, { passive: true });
    window.addEventListener('wheel', stopRestoring, { passive: true });
    window.addEventListener('touchmove', stopRestoring, { passive: true });
    window.addEventListener('keydown', key);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(saveTimer.current);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', showToolbar);
      window.removeEventListener('wheel', stopRestoring);
      window.removeEventListener('touchmove', stopRestoring);
      window.removeEventListener('keydown', key);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onVisibility);
      save();
    };
  }, [id, total]);

  async function favorite() {
    if (favoriteBusy.current) return;
    favoriteBusy.current = true;
    const enabled = !book.card.favorite;
    try {
      await api('/favorites/' + id, 'PUT', { kind: 'book', enabled });
      setBook(value => ({ ...value, card: { ...value.card, favorite: enabled } }));
      notify(enabled ? '已收藏' : '已取消收藏');
    } catch (err) { notify((err as Error).message); }
    finally { favoriteBusy.current = false; }
  }

  async function cover(index: number, target: BookView['targets'][number]) {
    if (coverBusy) return;
    setCoverBusy(true);
    try {
      await setImageCover(id, index, target);
      setMenu(false);
      notify('已更新「' + target.name + '」的封面');
    } catch (err) { notify((err as Error).message); }
    finally { setCoverBusy(false); }
  }

  function settled(index: number) {
    const position = restoring.current;
    if (position?.page === index) {
      requestAnimationFrame(() => {
        if (restoring.current !== position) return;
        align(index, position.offset);
        restoring.current = null;
      });
    }
    if (index === start && !visited.current) {
      visited.current = true;
      dirty.current = true;
      clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(save, 500);
    }
  }

  const coverAction = !!book.targets.length &&
    <div className={'cover-action' + (menu ? ' open' : '')}>
      <button className="icon-button" title="设置封面" aria-label={'将第 ' + (active + 1) + ' 页设为封面'}
        aria-expanded={menu} onClick={() => setMenu(!menu)}><ImagePlus /></button>
      {menu && <div className="cover-menu">
        {book.targets.map(target => <button key={target.id} disabled={coverBusy} onClick={() => void cover(active, target)}>
          {target.id === id ? '本书 · ' : '目录 · '}{target.name}
        </button>)}
      </div>}
    </div>;

  const widthValue = width.replace('custom:', '');
  const gapValue = Number(gap.replace('custom:', ''));
  const back = requested !== undefined || location.hash.includes('gallery=1') ? id : book.parent;
  const hide = full ? edge !== 'top' : !p.locked && hidden;
  return <div className={'reading '+p.background+(full?' immersive':'')+(sidebar && !full && wide?' with-side':'')}>
    <header className={'topbar reader-bar' + (hide && !menu ? ' reader-bar-hidden' : '')}>
      <div className="reader-name">
        <a className="icon-button" href={folderUrl(back)} title="返回书架" aria-label="返回书架" onClick={save}><ArrowLeft /></a>
        <button className="icon-button" title="缩略图栏" onClick={()=>full?setEdge('left'):wide?change({sidebar:!p.sidebar}):toggle(!mobileSide)}><PanelLeft/></button>
        <nav className="trail">{crumbs.map(c=><a key={c.id} href={folderUrl(c.id)}>{c.name}</a>)}</nav>
      </div>
      <div className="toolbar-actions">
        <div className="page-tools">
          <button title="首页" onClick={()=>jump(0)}><SkipBack/></button>
          <button title="上一页" onClick={()=>jump(active-1)}><ChevronLeft/></button>
          <PageNumber active={active} total={total} jump={jump} />
          <button title="下一页" onClick={()=>jump(active+1)}><ChevronRight/></button>
          <button title="末页" onClick={()=>jump(total-1)}><SkipForward/></button>
          <button title="缩小" onClick={()=>zoom(p.zoom/1.1)}><Minus/></button>
          <button title="原图 1:1" onClick={()=>change({width:'original',zoom:1},scope)}>1:1</button>
          <button title="放大" onClick={()=>zoom(p.zoom*1.1)}><Plus/></button>
          <button title="重置缩放" onClick={()=>change({width:'auto',zoom:1},scope)}><RotateCcw/></button>
          <button title="锁定顶栏" aria-pressed={p.locked} onClick={()=>change({locked:!p.locked})}><Pin/></button>
        </div>
        <ReaderSettings crumbs={crumbs} scope={scope} select={select}/>
        <button className="icon-button" title="全屏" onClick={()=>void (full?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>notify('无法切换全屏'))}>{full?<Minimize/>:<Maximize/>}</button>
        <button className="icon-button" aria-label={book.card.favorite ? '取消收藏' : '收藏本书'} aria-pressed={book.card.favorite}
          onClick={() => void favorite()}><Heart fill={book.card.favorite ? 'currentColor' : 'none'} /></button>
        {coverAction}
        {mode}
      </div>
    </header>
    {sidebar && <aside className="reader-sidebar">
      <div className="thumbnails" ref={thumbs}>
        {Array.from({length:total},(_,i)=><button key={i} aria-current={active===i} onClick={()=>{jump(i,true);toggle(false);}}>
          <img loading="lazy" src={pageUrl(id,i,'thumb')} alt=""/>{i+1}
        </button>)}
      </div>
      <footer className="sidebar-progress">
        <PageNumber active={active} total={total} jump={jump} />
        <span>{Math.round((active + 1) / total * 100)}%</span>
        <input type="range" aria-label="跳页" min="1" max={total} value={active+1} onChange={e=>jump(+e.target.value-1)}/>
      </footer>
    </aside>}
    {pending && <div className="toast countdown">{pending} · 反向滚动取消</div>}
    <main className="reader-main">
      <div ref={stack} className={'page-stack width-'+width+(p.limit?' limit':'')}
        style={{ '--page-width': /^\d+$/.test(widthValue) ? widthValue+'%' : '100%', '--page-gap':gapValue+'px','--zoom':p.zoom } as CSSProperties}>
        {Array.from({length:total},(_,index)=><Page key={index} url={pageUrl(id,index,p.network==='original'?undefined:p.network)} index={index}
          eager={index>=active-1 && index<=active+p.preload} primary={index===active} settled={settled}
          onContextMenu={imageMenu.open} />)}
      </div>
      <footer className="reader-footer">
        {book.previous ? <a href={bookUrl(book.previous.id)} onClick={save}><ArrowLeft size={18} /><span>上一本 · {book.previous.name}</span></a> : <span />}
        {book.next ? <a href={bookUrl(book.next.id)} onClick={save}><span>下一本 · {book.next.name}</span><ArrowRight size={18} /></a> : <span>已到本目录最后一本</span>}
      </footer>
    </main>
    {imageMenu.position && <ImageMenu book={id} position={imageMenu.position} targets={book.targets}
      close={imageMenu.close} notify={notify} />}
  </div>;
}

function Page({ index, url, eager, primary, settled, onContextMenu }: {
  index: number; url: string; eager: boolean; primary: boolean; settled: (index: number) => void;
  onContextMenu: (event: MouseEvent, index: number) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (eager) { setSeen(true); return; }
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setSeen(true); observer.disconnect(); }
    }, { rootMargin: '250px 0px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [eager, seen]);
  useEffect(() => { setFailed(false); setRetry(0); }, [url]);
  return <figure ref={ref} className="reader-page">
    <div className="page-media">
    {seen || eager ? failed ?
      <button className="placeholder" onClick={() => { setFailed(false); setRetry(value => value + 1); }}>第 {index + 1} 页加载失败，点击重试</button> :
      <img src={retry ? url + (url.includes('?') ? '&' : '?') + 'retry=' + retry : url}
        alt={'第 ' + (index + 1) + ' 页'} decoding="async" fetchPriority={primary ? 'high' : 'low'}
        onLoad={() => settled(index)} onError={() => { setFailed(true); settled(index); }}
        onContextMenu={event => onContextMenu(event, index)} />
      : <div className="placeholder" aria-label={'第 ' + (index + 1) + ' 页'} />}
    </div>
  </figure>;
}
