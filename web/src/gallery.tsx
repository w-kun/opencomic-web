import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { bookUrl, pageUrl } from './api.js';

export function Gallery({ id, count, size, columns, open }: {
  id: string; count: number; size: number; columns: number; open: (event: MouseEvent, index: number) => void;
}) {
  const wall = useRef<HTMLDivElement>(null);
  const pitch = Math.round(size * 1.5) + 42;
  const [range, set] = useState({ first: 0, rows: 0 });
  useLayoutEffect(() => {
    function measure() {
      const rect = wall.current!.getBoundingClientRect();
      const first = Math.max(0, Math.floor(-rect.top / pitch) - 2);
      const rows = Math.ceil(innerHeight / pitch) + 5;
      set(old => old.first === first && old.rows === rows ? old : { first, rows });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wall.current!);
    window.addEventListener('scroll', measure);
    return () => { observer.disconnect(); window.removeEventListener('scroll', measure); };
  }, [pitch, columns]);
  const { first, rows } = range;
  const start = first * columns;
  return <div ref={wall} className="gallery" style={{ height: Math.ceil(count / columns) * pitch,
    paddingTop: first * pitch, gridAutoRows: pitch+'px' }}>
    {Array.from({length:Math.min(count-start, rows*columns)}, (_,i) => i+start).map(index =>
      <a key={index} href={bookUrl(id,index)} onContextMenu={e => open(e,index)}>
        <div style={{height:pitch-42}}><img loading="lazy" decoding="async" src={pageUrl(id,index,'thumb')} alt={'第 ' + (index+1) + ' 页'}/></div>{index+1}
      </a>)}
  </div>;
}
