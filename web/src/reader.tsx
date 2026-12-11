import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Heart, ImagePlus } from 'lucide-react';
import type { BookView } from '../../server/app.js';
import { api, bookUrl, folderUrl, pageUrl } from './api.js';
import { ImageMenu, setImageCover, useImageMenu } from './image-menu.js';
import { ReaderSettings } from './reader-settings.js';
import { usePreference } from './main.js';

const focusPoint = () => Math.max(50, window.innerHeight * 0.43);

export function Reader({ id, page, mode, notify }: { id: string; page?: number; mode: ReactNode; notify: (message: string) => void }) {
  const [book, setBook] = useState<BookView>();
  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    api<BookView>('/books/' + id).then(value => { if (!disposed) setBook(value); }).catch(err => { if (!disposed) setError(err.message); });
    return () => { disposed = true; };
  }, [id]);
  if (!book) return <main className="message"><a href="#/folder/root">返回书架</a><p>{error || '正在打开漫画…'}</p></main>;
  return <Pages initial={book} page={page} mode={mode} notify={notify} />;
}

function Pages({ initial, page, mode, notify }: { initial: BookView; page?: number; mode: ReactNode; notify: (message: string) => void }) {
  const [book, setBook] = useState(initial);
  const [width, setWidth] = usePreference('width', 'fit');
  const [gap, setGap] = usePreference('page-gap', '30');
  const [network, setNetwork] = usePreference('network', 'original');
  const lite = network === 'lite';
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
  const current = useRef({ page: start, offset: requested !== undefined ? (start ? 0.01 : 0) : initial.card.progress?.offset ?? 0 });
  const restoring = useRef<{ page: number; offset: number } | null>(requested !== undefined || initial.card.progress ? current.current : null);
  const saveTimer = useRef<number>(undefined);
  const dirty = useRef(false);
  const visited = useRef(false);
  const saveQueue = useRef(Promise.resolve());
  const lastY = useRef(0);
  const favoriteBusy = useRef(false);

  function save() {
    if (!dirty.current) return;
    dirty.current = false;
    const snapshot = { ...current.current };
    saveQueue.current = saveQueue.current.then(async () => {
      await api('/books/' + id + '/progress', 'PUT', snapshot, true);
    }).catch(() => { dirty.current = true; });
  }

  function align(index: number, offset: number) {
    const element = stack.current?.children[index] as HTMLElement | undefined;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    const compensation = index === 0 && offset === 0 ? 48 : focusPoint();
    window.scrollTo(0, Math.max(0, window.scrollY + bounds.top + bounds.height * offset - compensation));
    lastY.current = window.scrollY;
  }

  useLayoutEffect(() => {
    if (restoring.current) align(start, restoring.current.offset);
    else window.scrollTo(0, 0);
  }, [start]);

  useLayoutEffect(() => {
    align(current.current.page, current.current.offset);
  }, [width, gap]);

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
        const position = current.current.page;
        restoring.current = null;
        const target = Math.max(0, Math.min(total - 1, position + direction));
        setActive(target);
        current.current = { page: target, offset: target ? 0.01 : 0 };
        align(target, current.current.offset);
        dirty.current = true;
        clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(save, 500);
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
  return <>
    <header className={'topbar reader-bar' + (hidden && !menu ? ' reader-bar-hidden' : '')}>
      <div className="reader-name">
        <a className="icon-button" href={folderUrl(requested === undefined ? book.parent : id)} title="返回书架" aria-label="返回书架" onClick={save}><ArrowLeft /></a>
        <h1 title={book.card.name}>{book.card.name}</h1>
      </div>
      <div className="toolbar-actions">
        <span className="page-number" aria-label="当前页 / 总页数">{active + 1} / {total}</span>
        <ReaderSettings width={width} gap={gap} lite={lite} onWidth={setWidth} onGap={setGap}
          onLite={() => setNetwork(lite ? 'original' : 'lite')} />
        <button className="icon-button" aria-label={book.card.favorite ? '取消收藏' : '收藏本书'} aria-pressed={book.card.favorite}
          onClick={() => void favorite()}><Heart fill={book.card.favorite ? 'currentColor' : 'none'} /></button>
        {coverAction}
        {mode}
      </div>
    </header>
    <main className={'reader-main' + (gapValue > 0 ? ' with-gap' : '')}>
      <div ref={stack} className={'page-stack' + (width === 'fit' || width === 'original' ? ' width-' + width : '')}
        style={{ '--page-width': /^\d+$/.test(widthValue) ? widthValue + '%' : '100%', '--page-gap': gapValue + 'px' } as CSSProperties}>
        {Array.from({ length: total }, (_, index) => <Page key={index} url={pageUrl(id, index, lite ? 'lite' : undefined)} index={index}
          eager={index >= active - 1 && index <= active + 4} primary={index === active} settled={settled}
          onContextMenu={imageMenu.open} />)}
      </div>
      <footer className="reader-footer">
        {book.previous ? <a href={bookUrl(book.previous.id)} onClick={save}><ArrowLeft size={18} /><span>上一本 · {book.previous.name}</span></a> : <span />}
        {book.next ? <a href={bookUrl(book.next.id)} onClick={save}><span>下一本 · {book.next.name}</span><ArrowRight size={18} /></a> : <span>已到本目录最后一本</span>}
      </footer>
    </main>
    {imageMenu.position && <ImageMenu book={id} position={imageMenu.position} targets={book.targets}
      close={imageMenu.close} notify={notify} />}
  </>;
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
