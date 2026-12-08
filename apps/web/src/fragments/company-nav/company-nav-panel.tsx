import { useId, type RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { ListRow } from '../../components/list-row';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { cn } from '../../components/utils';
import { type CompanyNavItem, companyNavTarget } from './company-nav-items';

// TanStack's own mark of an active link must agree with ours: the same address and anchor, not a part of it.
const EXACT = { exact: true, includeHash: true } as const;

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

interface CompanyNavPanelProps {
  readonly open: boolean;
  /** „Още“ or „Меню“. */
  readonly title: string;
  readonly companyId: string;
  readonly companyName: string | undefined;
  readonly rows: readonly CompanyNavItem[];
  readonly current: CompanyNavItem | undefined;
  readonly onClose: () => void;
  /** The button that opened the panel: the focus goes back to it. */
  readonly returnFocusTo: RefObject<HTMLButtonElement | null>;
}

// The panel from the right of the menu of a company (INV-109 К14–К16, К19): the title, the name of the company under it
// and the rows. A row opens its section and closes the panel; Esc and a click outside close it.
export function CompanyNavPanel({ open, title, companyId, companyName, rows, current, onClose, returnFocusTo }: CompanyNavPanelProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        {...(companyName === undefined ? { 'aria-describedby': undefined } : {})}
        onCloseAutoFocus={(event) => {
          // The panel opens without a trigger of Radix, so the focus goes back to its button here (К16), without a
          // scroll of the page (a row may have opened a section further down, К15).
          event.preventDefault();
          returnFocusTo.current?.focus({ preventScroll: true });
        }}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {companyName !== undefined && <SheetDescription>{companyName}</SheetDescription>}
        </SheetHeader>
        <ul className="grid gap-2">
          {rows.map((item) => (
            <PanelRow key={item.id} item={item} companyId={companyId} current={item === current} onOpen={onClose} />
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
