import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { bookUrl, pageUrl } from './api.js';

export function Gallery({ id, count, size, open }: {
  id: string; count: number; size: number; open: (event: MouseEvent, index: number) => void;
}) {
  const wall = useRef<HTMLDivElement>(null);
  const [range, set] = useState({ columns: 1, first: 0, rows: 0, pitch: 1 });
  useLayoutEffect(() => {
    function measure() {
      const rect = wall.current!.getBoundingClientRect();
      const columns = Math.max(1, Math.floor((rect.width + 16) / (size + 16)));
      const pitch = Math.round(((rect.width + 16) / columns - 16) * 1.5) + 42;
      const first = Math.max(0, Math.floor(-rect.top / pitch) - 2);
      const rows = Math.ceil(innerHeight / pitch) + 5;
      set(old => old.columns === columns && old.first === first && old.rows === rows && old.pitch === pitch ? old : { columns, first, rows, pitch });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wall.current!);
    window.addEventListener('scroll', measure);
    return () => { observer.disconnect(); window.removeEventListener('scroll', measure); };
  }, [size]);
  const { columns, first, rows, pitch } = range;
  const start = first * columns;
  return <div ref={wall} className="gallery" style={{ height: Math.ceil(count / columns) * pitch,
    paddingTop: first * pitch, gridAutoRows: pitch+'px', gridTemplateColumns: 'repeat(' + columns + ',1fr)' }}>
    {Array.from({length:Math.min(count-start, rows*columns)}, (_,i) => i+start).map(index =>
      <a key={index} href={bookUrl(id,index)} onContextMenu={e => open(e,index)}>
        <div style={{height:pitch-42}}><img src={pageUrl(id,index,'thumb')} loading="lazy" alt={'第 ' + (index+1) + ' 页'}/></div>{index+1}
      </a>)}
  </div>;
}
