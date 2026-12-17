import { useCallback, useLayoutEffect, useEffect, useRef, useState, type MouseEvent, type KeyboardEvent as ReactKeyEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Copy, Download, Folder, ImagePlus, Images } from 'lucide-react';
import type { BookView } from '../../server/app.js';
import { api, pageUrl } from './api.js';

type Target = BookView['targets'][number];
interface ImageMenuPosition { x: number; y: number; index: number }

export function useImageMenu() {
  const [position, setPosition] = useState<ImageMenuPosition>();
  const open = useCallback((event: MouseEvent, index: number) => {
    if (event.shiftKey) { setPosition(undefined); return; }
    event.preventDefault();
    setPosition({ x: event.clientX, y: event.clientY, index });
  }, []);
  return { position, open, close: () => setPosition(undefined) };
}

export async function setImageCover(book: string, index: number, target: Target) {
  return api<{ revision: number }>('/books/' + book + '/pages/' + index + '/cover', 'POST', { targetId: target.id });
}

async function pngOriginal(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Image unavailable');
  const blob = await response.blob();
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image conversion unavailable');
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
      if (result) resolve(result);
      else reject(new Error('Image conversion unavailable'));
    }, 'image/png'));
  } finally { bitmap.close(); }
}

export function ImageMenu({ book, position, targets, close, notify, updated }: {
  book: string; position: ImageMenuPosition; targets: Target[];
  close: () => void; notify: (message: string) => void; updated?: (id: string, revision: number) => void;
}) {
  const [expand, setExpand] = useState(false);
  const current = targets.find(target => target.id === book);
  const ancestors = targets.filter(target => target.id !== book);
  async function cover(target: Target) {
    close();
    try {
      const result = await setImageCover(book, position.index, target);
      updated?.(target.id, result.revision);
      notify('已更新「' + target.name + '」的封面');
    } catch (err) { notify((err as Error).message); }
  }

  async function copy() {
    close();
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('Clipboard unavailable');
      // Start the write during the click so browsers can retain user activation.
      const png = pngOriginal(pageUrl(book, position.index));
      void png.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      notify('已复制图像到剪贴板');
    } catch { notify('无法复制图像，请使用 HTTPS 并允许剪贴板访问。'); }
  }

  return <Menu position={position} close={close} expand={expand} label="图像操作">
    <button role="menuitem" disabled={!current} onClick={() => current && void cover(current)}><ImagePlus />将图片设置为海报</button>
    <button role="menuitem" disabled={!ancestors.length} aria-expanded={expand} onClick={() => setExpand(!expand)}>
      <Images />将图片设置为另一个文件夹的海报<ChevronRight className={expand ? 'expanded' : ''} />
    </button>
    {expand && <div className="menu-ancestors" role="group" aria-label="上层文件夹">
      {ancestors.map(target => <button key={target.id} role="menuitem" onClick={() => void cover(target)}><Folder />{target.name}</button>)}
    </div>}
    <hr role="separator" />
    <a role="menuitem" href={pageUrl(book, position.index) + '?download=1'} download onClick={close}><Download />保存图片</a>
    <button role="menuitem" onClick={() => void copy()}><Copy />将图像复制到剪贴板</button>
  </Menu>;
}

export function Menu({ position, close, expand, label, children }: {
  position: { x: number; y: number }; close: () => void; expand?: boolean; label: string; children: React.ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const openers = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const panel = menu.current;
    if (!panel) return;
    const { width, height } = panel.getBoundingClientRect();
    const inset = 8;
    panel.style.left = Math.max(inset, Math.min(position.x, document.documentElement.clientWidth - width - inset)) + 'px';
    panel.style.top = Math.max(inset, Math.min(position.y, window.innerHeight - height - inset)) + 'px';
  }, [position, expand]);

  useEffect(() => {
    openers.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menu.current?.querySelector<HTMLElement>('[role=menuitem]:not([disabled])')?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function outside(event: Event) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) close();
    }
    window.addEventListener('scroll', outside, true);
    window.addEventListener('resize', close);
    document.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('pointerdown', outside);
    };
  }, [close]);

  function keyboard(event: ReactKeyEvent) {
    if (event.target instanceof HTMLSelectElement) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      openers.current?.focus({ preventScroll: true });
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])') ?? []);
      const currentIndex = items.findIndex(item => item === document.activeElement);
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[nextIndex]?.focus();
    } else if (event.key === 'Tab') close();
  }

  return createPortal(<div ref={menu} className="image-menu" role="menu" aria-label={label} onKeyDown={keyboard}>
    {children}
  </div>, document.body);
}
