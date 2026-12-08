// @vitest-environment jsdom
// INV-214 К5–К7: the row of a list (reports/prototype-design-diff.md, section 3 „Ред в списък“; HTML prototype `.row`,
// `.row .end`, `.cell-main`, lines 239–242 and 226–228, and the rows of „Следващите 7 дни“, `.ag-it`, lines 594–602;
// A1-tablo.png). The places on the screen, the real Tab and Enter and the width of 375 px are measured again in a
// browser, in e2e/data-components-browser.test.mjs.
// К5: "Когато покажа `ListRow` със заглавие „ДДС за 11.2026“ и ред „12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД
// и др.“, тогава виждам сив ред със заоблени ъгли: заглавието е удебелено, редът под него е приглушен. Каквото подам за
// дясната страна (чип „НАП“, бутон „Отвори“), стои вдясно, центрирано по височина."
// К6: "Когато `ListRow` получи адрес или действие за целия ред, тогава целият ред е една връзка или един бутон, с видим
// фокус, а вдясно има стрелка. Когато вътре в реда има свои връзки или бутон (имена на фирми, „Отвори“), тогава редът
// не е бутон: кликат се само те и всяко се стига с Tab."
// К7: "Когато заглавието или редът под него са по-дълги от мястото, тогава се пренасят на нов ред и не избутват дясната
// страна извън реда. При 375 px страницата не се превърта настрани."
//
// Contract this test assumes: `ListRow` from components/list-row.tsx with `title`, `description` (the muted line under
// it), `end` (what stands on the right: a chip, a button), and for the whole row either `link` (one element that
// renders an <a>, a router Link in the app) or `onClick` (the row is a button), never both.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Badge } from './badge';
import { Button } from './button';
import { ListRow } from './list-row';

afterEach(cleanup);

const classesOf = (el: Element | null | undefined) => (el ? [...el.classList] : []);
const TITLE = 'ДДС за 11.2026';
const LINE = '12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др.';

describe('ListRow', () => {
  test('К5: a grey row with round corners: the title bold, the line under it muted', () => {
    const { container } = render(<ListRow title={TITLE} description={LINE} />);
    const row = container.firstElementChild;
    expect(classesOf(row)).toEqual(expect.arrayContaining(['bg-muted', 'rounded-lg', 'flex', 'items-center']));
    const title = screen.getByText(TITLE);
    expect(classesOf(title)).toContain('font-semibold');
    const line = screen.getByText(LINE);
    expect(classesOf(line)).toEqual(expect.arrayContaining(['text-xs', 'text-muted-foreground']));
    expect(title.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // Only text: no button, no link, no arrow.
    expect(container.querySelectorAll('a, button, svg')).toHaveLength(0);
  });

  test('К5: what is given for the right side (chip „НАП“, button „Отвори“) stands on the right, centred in height', () => {
    render(
      <ListRow
        title={TITLE}
        description={LINE}
        end={
          <>
            <Badge variant="secondary">НАП</Badge>
            <Button variant="inverse" size="sm">
              Отвори
            </Button>
          </>
        }
      />,
    );
    const chip = screen.getByText('НАП');
    const button = screen.getByRole('button', { name: 'Отвори' });
    const end = chip.parentElement;
    expect(end).toBe(button.parentElement);
    expect(classesOf(end)).toEqual(expect.arrayContaining(['flex', 'items-center', 'ml-auto', 'flex-none']));
    // The right side comes after the text, in the same row.
    const row = end?.parentElement;
    expect(row?.lastElementChild).toBe(end);
    expect(screen.getByText(TITLE).compareDocumentPosition(chip)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(classesOf(row)).toContain('items-center');
  });

  test('К6: with an address the whole row is one link with the focus ring and an arrow on the right', () => {
    const { container } = render(
      <ListRow title={TITLE} description={LINE} end={<Badge variant="secondary">НАП</Badge>} link={<a href="#vat-2026-11" />} />,
    );
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(container.firstElementChild).toBe(link);
    expect(link?.getAttribute('href')).toBe('#vat-2026-11');
    expect(link?.textContent).toBe(`${TITLE}${LINE}НАП`);
    expect(classesOf(link)).toEqual(expect.arrayContaining(['bg-muted', 'rounded-lg', 'focus-visible:ring-2', 'focus-visible:ring-ring']));
    expect(screen.queryByRole('button')).toBeNull();
    // The arrow is the last thing on the right, after the chip, and is not read.
    const arrow = link?.querySelector('svg');
    expect(arrow?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('НАП').compareDocumentPosition(arrow ?? link ?? container)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test('К6: with an action the whole row is one button with the focus ring and an arrow on the right', () => {
    const onClick = vi.fn();
    const { container } = render(<ListRow title="Банка · до 31.10" description="42 движения, сверени от AI" onClick={onClick} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    const [button] = buttons;
    expect(container.firstElementChild).toBe(button);
    expect(button?.getAttribute('type')).toBe('button');
    expect(classesOf(button)).toEqual(expect.arrayContaining(['w-full', 'text-left', 'focus-visible:ring-2', 'focus-visible:ring-ring']));
    expect(button?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    if (button) fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('К6: with links and a button of its own inside, the row is not a button: only they take a click and Tab reaches each', () => {
    const { container } = render(
      <ListRow
        title="ДДС за октомври"
        description={
          <>
            61 фирми: <a href="#firm-a">Фирма А ЕООД</a>, <a href="#firm-b">Фирма Б ООД</a> и др.
          </>
        }
        end={
          <>
            <Badge variant="secondary">НАП</Badge>
            <Button variant="inverse" size="sm">
              Отвори
            </Button>
          </>
        }
      />,
    );
    const row = container.firstElementChild;
    expect(row?.tagName).toBe('DIV');
    expect(row?.hasAttribute('tabindex')).toBe(false);
    expect(row?.getAttribute('role')).toBeNull();
    expect(classesOf(row)).not.toContain('focus-visible:ring-2');
    // No arrow: the row itself does not lead anywhere.
    expect(row?.querySelector('svg')).toBeNull();
    const stops = [...(row?.querySelectorAll('a[href], button') ?? [])];
    expect(stops.map((el) => el.textContent)).toEqual(['Фирма А ЕООД', 'Фирма Б ООД', 'Отвори']);
    // No control inside another one.
    for (const el of stops) expect(el.parentElement?.closest('a, button')).toBeNull();
  });

  test('К7: a long title and a long line break onto new lines and do not push the right side out of the row', () => {
    const long = 'Много Дълго Име На Една Тестова Фирма За Проверка На Пренасянето ЕООД';
    render(<ListRow title={long} description={`${long} · ${long}`} end={<Badge variant="secondary">НАП</Badge>} />);
    const title = screen.getByText(long);
    const text = title.parentElement;
    // The text column may shrink below its content and breaks inside a long word; the right side never shrinks.
    expect(classesOf(text)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1']));
    expect(classesOf(title)).toContain('wrap-break-word');
    expect(classesOf(screen.getByText(`${long} · ${long}`))).toContain('wrap-break-word');
    const end = screen.getByText('НАП').parentElement;
    expect(classesOf(end)).toContain('flex-none');
    // On a narrow row the right side goes under the text, still on the right (the prototype's `.ag-it` under 520 px).
    expect(classesOf(end?.parentElement)).toContain('flex-wrap');
  });

  test('К6: a row that is a link and a button at once does not compile', () => {
    // `pnpm typecheck` fails on this line if both are allowed together: the directive then has no error to expect.
    // @ts-expect-error К6: the whole row is either one link or one button
    const both = <ListRow title={TITLE} link={<a href="#x" />} onClick={() => undefined} />;
    expect(both).toBeTruthy();
  });
});
