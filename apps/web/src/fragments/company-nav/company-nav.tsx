import { useId, useRef, useState, type RefObject } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { ListRow } from '../../components/list-row';
import { NavPill, NavPills } from '../../components/nav-pills';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { cn } from '../../components/utils';
import { companyNavItems, type CompanyNavItem, companyNavTarget, currentCompanyNavItem } from './company-nav-items';
import { t } from '../../i18n/t';

// TanStack's own mark of an active link must agree with ours: the same address and anchor, not a part of it.
const EXACT = { exact: true, includeHash: true } as const;

type Panel = 'more' | 'menu';

interface PanelRowProps {
  readonly item: CompanyNavItem;
  readonly companyId: string;
  readonly current: boolean;
  readonly onOpen: () => void;
}

// A row of a panel (the prototype's „Още“, More-oshte.png): the grey row of a list with the name, the sentence under it
// and the arrow, all one link. The link is named by the label and described by the sentence (hidden from the name, so
// the name is the label a person sees in bold), so a screen reader says „Срокове, link, Законовите срокове и
// напомнянията“. The row of the open section is marked (К15, К19).
function PanelRow({ item, companyId, current, onOpen }: PanelRowProps) {
  const hintId = useId();
  const { path, hash } = companyNavTarget(item, companyId);
  return (
    <li>
      <ListRow
        title={item.label}
        description={
          item.hint === undefined ? undefined : (
            <span id={hintId} aria-hidden="true">
              {item.hint}
            </span>
          )
        }
        className={cn(current && 'inset-shadow-line-pressed')}
        link={
          <Link
            to={path}
            {...(hash === '' ? {} : { hash })}
            activeOptions={EXACT}
            aria-current={current ? 'page' : undefined}
            aria-describedby={item.hint === undefined ? undefined : hintId}
            onClick={onOpen}
          />
        }
      />
    </li>
  );
}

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
      <Sheet open={panel !== null} onOpenChange={(next) => !next && close()}>
        <SheetContent
          {...(companyName === undefined ? { 'aria-describedby': undefined } : {})}
          onCloseAutoFocus={(event) => {
            // The panel opens without a trigger of Radix, so the focus goes back to its button here (К16), without a
            // scroll of the page (a row may have opened a section further down, К15).
            event.preventDefault();
            returnTo[shown].current?.focus({ preventScroll: true });
          }}
        >
          <SheetHeader>
            <SheetTitle>{shown === 'menu' ? t('companyNav.menu') : t('companyNav.more')}</SheetTitle>
            {companyName !== undefined && <SheetDescription>{companyName}</SheetDescription>}
          </SheetHeader>
          <ul className="grid gap-2">
            {rows.map((item) => (
              <PanelRow key={item.id} item={item} companyId={companyId} current={item === current} onOpen={close} />
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
