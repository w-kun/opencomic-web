import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { bookUrl, pageUrl } from './api.js';

export function Gallery({ id, count, open }: {
  id: string; count: number; open: (event: MouseEvent, index: number) => void;
}) {
  const wall = useRef<HTMLDivElement>(null);
  const [range, set] = useState({ columns: 1, first: 0, rows: 6 });
  useLayoutEffect(() => {
    function measure() {
      const rect = wall.current!.getBoundingClientRect();
      const columns = Math.max(1, Math.floor(rect.width / 174));
      const first = Math.max(0, Math.floor(-rect.top / 250) - 2);
      const rows = Math.ceil(innerHeight / 250) + 5;
      set(old => old.columns === columns && old.first === first && old.rows === rows ? old : { columns, first, rows });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wall.current!);
    window.addEventListener('scroll', measure);
    return () => { observer.disconnect(); window.removeEventListener('scroll', measure); };
  }, []);
  const { columns, first, rows } = range;
  const start = first * columns;
  return <div ref={wall} className="gallery" style={{ height: Math.ceil(count / columns) * 250,
    paddingTop: first * 250, gridTemplateColumns: 'repeat(' + columns + ',1fr)' }}>
    {Array.from({length:Math.min(count-start, rows*columns)}, (_,i) => i+start).map(index =>
      <a key={index} href={bookUrl(id,index)} onContextMenu={e => open(e,index)}>
        <img src={pageUrl(id,index,'thumb')} loading="lazy" alt={'第 ' + (index+1) + ' 页'}/>{index+1}
      </a>)}
  </div>;
}
