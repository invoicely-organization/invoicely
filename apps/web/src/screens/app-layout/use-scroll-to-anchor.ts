import { useEffect } from 'react';
import { useLocation } from '@tanstack/react-router';

// How long the frame waits for the element of the anchor (its screen loads its data first), and how long after that it
// keeps it in sight while the parts above it still load and push it down.
const WAIT_FOR_ANCHOR_MS = 10_000;
const SETTLE_MS = 2_000;
// What the person does to scroll by themselves: from then on the page is theirs.
const PERSON_SCROLLS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;

// The id of the anchor; a broken one (`#%E0`) is no anchor, never an error of the frame.
function anchorId(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return '';
  }
}

// INV-109 К15: an address with an anchor (/c/{companyId}#bank-accounts, the row „Банкови сметки“ of „Още“) shows the
// element of that id at the top of the window, without a scroll of the person. The screen draws it only after its data
// has come, so the frame waits for it; until the parts above it have loaded too, it keeps it in sight, unless the person
// scrolls meanwhile.
export function useScrollToAnchor(): void {
  const { pathname, hash } = useLocation({ select: (location) => ({ pathname: location.pathname, hash: location.hash }) });

  useEffect(() => {
    const id = anchorId(hash);
    if (id === '') return undefined;
    let foundAt: number | null = null;
    let stopped = false;

    const stop = () => {
      stopped = true;
      observer.disconnect();
      for (const event of PERSON_SCROLLS) window.removeEventListener(event, stop);
    };
    const show = () => {
      if (stopped) return;
      const element = document.getElementById(id);
      if (element === null) return;
      foundAt ??= Date.now();
      if (Date.now() - foundAt > SETTLE_MS) {
        stop();
        return;
      }
      const top = element.getBoundingClientRect().top;
      if (Math.abs(top) > 1) element.scrollIntoView({ block: 'start' });
    };
    const observer = new MutationObserver(show);
    observer.observe(document.body, { childList: true, subtree: true });
    for (const event of PERSON_SCROLLS) window.addEventListener(event, stop, { passive: true });
    const timer = setTimeout(stop, WAIT_FOR_ANCHOR_MS);
    show();

    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [pathname, hash]);
}
