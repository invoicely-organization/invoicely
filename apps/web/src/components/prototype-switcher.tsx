/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. The floating bar of a UI prototype: ‹ variant › at the bottom centre, ← and → on the keyboard
// (not inside a field). Dark and with a shadow, so it is plainly not part of the design. Only in a dev build.
import { useEffect, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PrototypeSwitcherProps {
  readonly variants: readonly { readonly key: string; readonly name: string }[];
  readonly current: string;
  readonly onChange: (key: string) => void;
  // More controls of the prototype (persona, screen, state), shown after the arrows.
  readonly children?: ReactNode;
}

export function PrototypeSwitcher({ variants, current, onChange, children }: PrototypeSwitcherProps) {
  const index = Math.max(
    0,
    variants.findIndex((v) => v.key === current),
  );

  function step(by: number): void {
    const next = variants[(index + by + variants.length) % variants.length];
    if (next !== undefined) onChange(next.key);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      const el = e.target;
      if (el instanceof HTMLElement && (el.closest('input, textarea, select, [contenteditable]') !== null || el.isContentEditable)) return;
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!import.meta.env.DEV) return null;
  const v = variants[index];

  return (
    <div className="fixed bottom-2 left-1/2 z-[100] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto [scrollbar-width:none] rounded-2xl bg-black/90 px-1.5 py-1 text-xs whitespace-nowrap text-white shadow-lg sm:bottom-4 sm:gap-2 sm:px-2 sm:py-1.5">
      <button type="button" className="rounded-full p-1.5 hover:bg-white/15" onClick={() => step(-1)} aria-label="Предишен вариант">
        <ChevronLeft className="size-4" />
      </button>
      <span className="text-center font-semibold" title={v?.name}>
        <span className="sm:hidden">{v === undefined ? current : v.key}</span>
        <span className="hidden sm:inline">{v === undefined ? current : `${v.key} (${v.name})`}</span>
      </span>
      <button type="button" className="rounded-full p-1.5 hover:bg-white/15" onClick={() => step(1)} aria-label="Следващ вариант">
        <ChevronRight className="size-4" />
      </button>
      {children}
    </div>
  );
}
