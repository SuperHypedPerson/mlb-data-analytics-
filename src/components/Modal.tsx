import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/** Native dialog, so focus is trapped and Escape closes it. */
export function Modal({ title, onClose, children, drawer }: { title: ReactNode; onClose: () => void; children: ReactNode; drawer?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
      className={`bg-canvas text-ink backdrop:bg-slate-950/45 ${drawer ? 'm-0 ml-auto h-dvh max-h-none w-full max-w-[1020px]' : 'm-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-3xl rounded-2xl'}`}>
      <div className={`flex flex-col ${drawer ? 'h-full' : 'max-h-[88dvh]'}`}>
        <header className="flex items-center gap-3 border-b border-line bg-surface px-5 py-3">
          <div className="min-w-0 flex-1">{title}</div>
          <button type="button" className="btn w-9 px-0" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </dialog>
  );
}
