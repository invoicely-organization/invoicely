import * as React from 'react';
import { Slot, Slottable } from '@radix-ui/react-slot';
import { ChevronRight } from 'lucide-react';
import { cn } from './utils';

// The row of a list in a card (reports/prototype-design-diff.md, section 3 „Ред в списък“; HTML `.row`, `.row .end`,
// `.cell-main`, lines 226–242, and the rows of „Следващите 7 дни“, `.ag-it`, lines 594–602): a grey row with round
// corners, on the left the bold title and the muted line under it, on the right a place for a chip and a button.
// The whole row is either one link (`link`: one element that renders an <a>, a router Link in the app, given the look
// and the content here) or one button (`onClick`); then an arrow stands on the right and nothing inside may be a link or
// a button of its own (a control inside a control is an error for a screen reader). A row with its own links or
// buttons inside (names of firms, „Отвори“) is neither: only they take a click.
// Long texts break onto new lines (inside a long word, too) and never push the right side out; when the text would get
// narrower than 12 rem, the right side goes under it, still on the right (the prototype's `.ag-it` under 520 px).
type WholeRow =
  | { readonly link?: undefined; readonly onClick?: undefined }
  | {
      /** The whole row is this link, e.g. <Link to="/periods/$id" params={…} />. */
      readonly link: React.ReactElement;
      readonly onClick?: undefined;
    }
  | {
      readonly link?: undefined;
      /** The whole row is one button. */
      readonly onClick: React.MouseEventHandler<HTMLButtonElement>;
    };

type ListRowProps = WholeRow & {
  /** The bold title, e.g. „ДДС за 11.2026“. */
  readonly title: React.ReactNode;
  /** The muted line under the title. */
  readonly description?: React.ReactNode;
  /** What stands on the right, centred in height: a chip, a button; in a row that is a link or a button, only a chip. */
  readonly end?: React.ReactNode;
  readonly className?: string;
};

const rowClasses = 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted px-3.5 py-3 text-left text-base text-foreground';
const wholeRowClasses =
  'w-full no-underline outline-none hover:inset-shadow-line focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card';

function ListRow({ title, description, end, link, onClick, className }: ListRowProps) {
  const whole = link !== undefined || onClick !== undefined;
  const parts = (
    <>
      <span className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <span className="font-semibold wrap-break-word">{title}</span>
        {description !== undefined && <span className="text-xs text-muted-foreground wrap-break-word">{description}</span>}
      </span>
      {(end !== undefined || whole) && (
        <span className="ml-auto flex flex-none items-center gap-2 text-muted-foreground">
          {end}
          {whole && <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
        </span>
      )}
    </>
  );
  if (link !== undefined) {
    return (
      <Slot data-slot="list-row" className={cn(rowClasses, wholeRowClasses, className)}>
        <Slottable>{link}</Slottable>
        {parts}
      </Slot>
    );
  }
  if (onClick !== undefined) {
    return (
      <button data-slot="list-row" type="button" onClick={onClick} className={cn(rowClasses, wholeRowClasses, className)}>
        {parts}
      </button>
    );
  }
  return (
    <div data-slot="list-row" className={cn(rowClasses, className)}>
      {parts}
    </div>
  );
}

export { ListRow };
export type { ListRowProps };
