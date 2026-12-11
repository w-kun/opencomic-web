import { useEffect, useRef, useState, type ReactNode } from 'react';

export function Popover({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', dismiss);
    };
  }, [open]);

  return <div className="toolbar-popover" ref={root}>
    <button ref={trigger} className="icon-button" title={label} aria-label={label} aria-expanded={open}
      onClick={() => setOpen(!open)}>{icon}</button>
    {open && <div className="popover-panel" role="group" aria-label={label}>{children}</div>}
  </div>;
}
