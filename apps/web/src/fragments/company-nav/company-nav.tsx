import { lazy, Suspense, useRef, useState, type RefObject } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { NavPill, NavPills } from '../../components/nav-pills';
import { companyNavItems, type CompanyNavItem, companyNavTarget, currentCompanyNavItem } from './company-nav-items';
import { t } from '../../i18n/t';

// The panel („Още“, „Меню“) and the frame it is drawn in are a file of their own, asked for at the first opening
// (ADR-001 §15: not with the screen).
const CompanyNavPanel = lazy(() => import('./company-nav-panel').then((m) => ({ default: m.CompanyNavPanel })));

// TanStack's own mark of an active link must agree with ours: the same address and anchor, not a part of it.
const EXACT = { exact: true, includeHash: true } as const;

type Panel = 'more' | 'menu';

interface CompanyNavProps {
  /** The company of the address (ADR-001 §3). */
  readonly companyId: string;
  /** Its name, under the title of a panel, as under „Още“ in the prototype; none while it loads. */
  readonly companyName?: string | undefined;
  /** The points and rows; the file company-nav-items.ts unless a test gives others. */
  readonly items?: readonly CompanyNavItem[];
}

// INV-109: the menu of a company in the top part of every screen under /c/$companyId (Yoan, 01.12.2026: "максимално
// лесно за използване и навигиране ... сгъващо се меню от дясно като drawer"). One white pill (components NavPills) with
// the points of the bar and „Още“, which opens the panel „Още“ on the right with the other sections (К10, К14). The point
// of the open section is the black pill; when it is a row of „Още“, „Още“ is (К10, К11). Under 768px the pill holds only
// „Меню“, whose panel is the whole menu: the points of the bar, the rows only for a phone, then the rows of „Още“
// (К19). A row opens its section and closes the panel; Esc and a click outside close it and the focus goes back to the
// button that opened it (К15, К16). Every section is one click (the bar) or two („Още“, then the row) away (К17).
export function CompanyNav({ companyId, companyName, items = companyNavItems }: CompanyNavProps) {
  const { pathname, hash } = useLocation({ select: (location) => ({ pathname: location.pathname, hash: location.hash }) });
  const [panel, setPanel] = useState<Panel | null>(null);
  // The panel that opened last: its rows and title stay while it slides out, and the focus goes back to its button.
  const [shown, setShown] = useState<Panel>('more');
  // The file of the panel is asked for at the first opening; after it the panel stays, closed, for its slide out.
  const [opened, setOpened] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  const on = items.filter((item) => item.enabled);
  const bar = on.filter((item) => item.place === 'bar');
  const more = on.filter((item) => item.place === 'more');
  const phoneRows = on.filter((item) => item.phone);
  // К19: on a phone first the points of the bar, then the rows only for a phone, then the rows of „Още“.
  const phoneOrder = [
    ...phoneRows.filter((item) => item.place === 'bar'),
    ...phoneRows.filter((item) => item.place === 'phone'),
    ...phoneRows.filter((item) => item.place === 'more'),
  ];
  const current = currentCompanyNavItem(on, companyId, pathname, hash);

  function open(which: Panel): void {
    setShown(which);
    setPanel(which);
    setOpened(true);
  }

  const close = () => setPanel(null);
  const returnTo: Record<Panel, RefObject<HTMLButtonElement | null>> = { more: moreButton, menu: menuButton };
  const rows = shown === 'menu' ? phoneOrder : more;

  return (
    <>
      <NavPills label={t('companyNav.label')}>
        {bar.map((item) => {
          const target = companyNavTarget(item, companyId);
          return (
            <NavPill key={item.id} asChild current={item === current} className="max-md:hidden">
              <Link to={target.path} {...(target.hash === '' ? {} : { hash: target.hash })} activeOptions={EXACT}>
                {item.label}
              </Link>
            </NavPill>
          );
        })}
        <NavPill
          ref={moreButton}
          current={current?.place === 'more'}
          expanded={panel === 'more'}
          className="max-md:hidden"
          onClick={() => open('more')}
        >
          {t('companyNav.more')}
        </NavPill>
        <NavPill ref={menuButton} expanded={panel === 'menu'} className="md:hidden" onClick={() => open('menu')}>
          {t('companyNav.menu')}
        </NavPill>
      </NavPills>
      {opened && (
        <Suspense fallback={null}>
          <CompanyNavPanel
            open={panel !== null}
            title={shown === 'menu' ? t('companyNav.menu') : t('companyNav.more')}
            companyId={companyId}
            companyName={companyName}
            rows={rows}
            current={current}
            onClose={close}
            returnFocusTo={returnTo[shown]}
          />
        </Suspense>
      )}
    </>
  );
}
