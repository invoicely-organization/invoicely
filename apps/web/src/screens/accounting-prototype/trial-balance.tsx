/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway: „Оборотна ведомост“ for December 2026, made from the opening balances and the entries.
//   A  The classic sheet: six columns (начално салдо, обороти, крайно салдо, each Дт and Кт), the synthetic accounts,
//      the analytical ones under them on demand, the totals; a wide table that scrolls inside on a phone.
//   B  Phone first: one row per account with its closing balance; a tap opens the six numbers and the analytics.
//      The three equalities (Дт = Кт) on top, as the check that the books are right.
//   C  By classes, with one pair of columns at a time (начално / обороти / крайно), so it fits any width without
//      scrolling; subtotals per class.
import { Fragment, useState } from 'react';
import { Check, ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { Segmented } from '../../components/segmented';
import { cn } from '../../components/utils';
import type { VariantProps } from './accounting-prototype-screen';
import { account, accountName, CLASSES, synthetic, totals, turnover, useBooks, type TurnoverRow } from './data';
import { Money, Panel } from './ui';

const PERIOD = '01.12.2026 – 31.12.2026';

function useSheet() {
  const { entries } = useBooks();
  const detail = turnover(entries, true);
  const synth = synthetic(turnover(entries, false));
  return { detail, synth, total: totals(synth) };
}

/** The rows under a synthetic account: its analytical accounts, and its analytics (counterparty, bank account). */
function childrenOf(code: string, detail: readonly TurnoverRow[]): readonly TurnoverRow[] {
  return detail.filter((r) => (account(r.code)?.parent ?? r.code) === code && (r.code !== code || r.analytic !== undefined));
}

function Checks({ total }: { readonly total: ReturnType<typeof totals> }) {
  const ok = total.openD === total.openK && total.turnD === total.turnK && total.closeD === total.closeK;
  const item = (label: string, d: number, k: number) => (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn('flex items-center gap-1', d === k ? 'text-success' : 'text-destructive')}>
        <Money cents={d} /> {d === k ? '=' : '≠'} <Money cents={k} />
      </span>
    </li>
  );
  return (
    <Panel className="flex flex-col gap-2">
      <p className={cn('flex items-center gap-1.5 font-semibold', ok ? 'text-success' : 'text-destructive')}>
        {ok ? <Check aria-hidden="true" className="size-4" /> : <TriangleAlert aria-hidden="true" className="size-4" />}
        {ok ? 'Ведомостта се равнява' : 'Ведомостта не се равнява'}
      </p>
      <ul className="flex flex-col gap-1">
        {item('Начални салда Дт = Кт', total.openD, total.openK)}
        {item('Обороти Дт = Кт', total.turnD, total.turnK)}
        {item('Крайни салда Дт = Кт', total.closeD, total.closeK)}
      </ul>
    </Panel>
  );
}

/* ------------------------------------------------------------------ A ------------------------------------------------------------------ */

export function TrialBalanceA({ onGo }: VariantProps) {
  const { detail, synth, total } = useSheet();
  const [analytic, setAnalytic] = useState(false);
  const cells = (r: Omit<TurnoverRow, 'code'>) =>
    (['openD', 'openK', 'turnD', 'turnK', 'closeD', 'closeK'] as const).map((k) => (
      <td key={k} className="py-2 pr-3 text-right">
        <Money cents={r[k]} blankZero />
      </td>
    ));
  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          <span className="font-semibold">Период</span> {PERIOD}
        </p>
        <FilterChip pressed={analytic} onClick={() => setAnalytic(!analytic)}>
          С аналитичните сметки
        </FilterChip>
      </Panel>
      <Panel className="overflow-hidden p-0 md:p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th rowSpan={2} className="px-3 py-2 text-left font-medium md:px-4">
                  Сметка
                </th>
                <th colSpan={2} className="border-b py-1.5 pr-3 text-right font-medium">
                  Начално салдо
                </th>
                <th colSpan={2} className="border-b py-1.5 pr-3 text-right font-medium">
                  Обороти
                </th>
                <th colSpan={2} className="border-b py-1.5 pr-3 text-right font-medium">
                  Крайно салдо
                </th>
              </tr>
              <tr className="border-b">
                {['Дебит', 'Кредит', 'Дебит', 'Кредит', 'Дебит', 'Кредит'].map((h, i) => (
                  <th key={i} className="py-1.5 pr-3 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {synth.map((r) => (
                <Fragment key={r.code}>
                  <tr className="border-b hover:bg-secondary">
                    <td className="max-w-72 px-3 py-2 md:px-4">
                      <button type="button" className="text-left hover:underline" onClick={() => onGo('journal', { v: 'C', a: r.code })}>
                        <span className="font-semibold tabular-nums">{r.code}</span> <span className="text-muted-foreground">{accountName(r.code)}</span>
                      </button>
                    </td>
                    {cells(r)}
                  </tr>
                  {analytic &&
                    childrenOf(r.code, detail).map((c) => (
                      <tr key={`${c.code}|${c.analytic ?? ''}`} className="border-b bg-secondary/50 text-xs">
                        <td className="max-w-72 py-1.5 pr-3 pl-8 md:pl-10">
                          <span className="block truncate">{c.analytic ?? `${c.code} ${accountName(c.code)}`}</span>
                        </td>
                        {cells(c)}
                      </tr>
                    ))}
                </Fragment>
              ))}
              <tr className="bg-secondary font-semibold">
                <td className="px-3 py-2.5 md:px-4">Общо</td>
                {cells(total)}
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
      <Checks total={total} />
    </div>
  );
}

/* ------------------------------------------------------------------ B ------------------------------------------------------------------ */

export function TrialBalanceB({ onGo }: VariantProps) {
  const { detail, synth, total } = useSheet();
  const [open, setOpen] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const rows = synth.filter((r) => !moved || r.turnD !== 0 || r.turnK !== 0);
  return (
    <div className="flex flex-col gap-3">
      <Checks total={total} />
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-sm text-muted-foreground">{PERIOD}</p>
        <FilterChip pressed={moved} onClick={() => setMoved(!moved)}>
          Само с движение
        </FilterChip>
      </div>
      <Panel className="p-0 md:p-0">
        <ul>
          {rows.map((r) => {
            const net = r.closeD - r.closeK;
            const isOpen = open === r.code;
            const kids = childrenOf(r.code, detail);
            return (
              <li key={r.code} className="border-b last:border-0">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.code)} className="flex w-full items-center gap-2 px-3 py-3 text-left hover:bg-secondary md:px-4">
                  {isOpen ? <ChevronDown aria-hidden="true" className="size-4 shrink-0" /> : <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold tabular-nums">{r.code}</span> <span className="text-sm">{accountName(r.code)}</span>
                    {(r.turnD !== 0 || r.turnK !== 0) && <span className="block text-xs text-muted-foreground">движение през месеца</span>}
                  </span>
                  <span className="text-right">
                    <Money cents={Math.abs(net)} className="font-semibold" />
                    <span className="block text-xs text-muted-foreground">{net === 0 ? 'нулево' : net > 0 ? 'дебитно' : 'кредитно'}</span>
                  </span>
                </button>
                {isOpen && (
                  <div className="flex flex-col gap-3 bg-secondary px-3 pt-2 pb-3 md:px-4">
                    <dl className="grid grid-cols-3 gap-2 text-xs">
                      {(
                        [
                          ['Начално', r.openD, r.openK],
                          ['Обороти', r.turnD, r.turnK],
                          ['Крайно', r.closeD, r.closeK],
                        ] as const
                      ).map(([label, d, k]) => (
                        <div key={label} className="rounded-xl bg-card p-2">
                          <dt className="font-semibold">{label}</dt>
                          <dd className="flex justify-between gap-1">
                            <span className="text-muted-foreground">Дт</span> <Money cents={d} blankZero />
                          </dd>
                          <dd className="flex justify-between gap-1">
                            <span className="text-muted-foreground">Кт</span> <Money cents={k} blankZero />
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {kids.length > 0 && (
                      <ul className="flex flex-col gap-1 text-sm">
                        {kids.map((c) => {
                          const n = c.closeD - c.closeK;
                          return (
                            <li key={`${c.code}|${c.analytic ?? ''}`} className="flex justify-between gap-2">
                              <span className="min-w-0 truncate">{c.analytic ?? `${c.code} ${accountName(c.code)}`}</span>
                              <span className="shrink-0">
                                <Money cents={Math.abs(n)} /> <span className="text-xs text-muted-foreground">{n === 0 ? '' : n > 0 ? 'Дт' : 'Кт'}</span>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => onGo('journal', { v: 'C', a: r.code })}>
                      Главна книга на {r.code}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ C ------------------------------------------------------------------ */

type Pair = 'open' | 'turn' | 'close';

export function TrialBalanceC({ onGo }: VariantProps) {
  const { synth, total } = useSheet();
  const [pair, setPair] = useState<Pair>('close');
  const d = (r: Omit<TurnoverRow, 'code'>) => (pair === 'open' ? r.openD : pair === 'turn' ? r.turnD : r.closeD);
  const k = (r: Omit<TurnoverRow, 'code'>) => (pair === 'open' ? r.openK : pair === 'turn' ? r.turnK : r.closeK);
  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-col gap-3">
        <Segmented
          label="Колони"
          wide
          value={pair}
          onValueChange={setPair}
          options={[
            { value: 'open', label: 'Начално салдо' },
            { value: 'turn', label: 'Обороти' },
            { value: 'close', label: 'Крайно салдо' },
          ]}
        />
        <p className="text-sm text-muted-foreground">{PERIOD}</p>
      </Panel>
      <Panel className="p-0 md:p-0">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col />
            <col className="w-28 md:w-36" />
            <col className="w-28 md:w-36" />
          </colgroup>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-3 py-2.5 text-left font-medium md:px-4">Сметка</th>
              <th className="py-2.5 pr-3 text-right font-medium">Дебит</th>
              <th className="py-2.5 pr-3 text-right font-medium md:pr-4">Кредит</th>
            </tr>
          </thead>
          <tbody>
            {CLASSES.map((c) => {
              const rows = synth.filter((r) => r.code.startsWith(String(c.no)));
              if (rows.length === 0) return null;
              const sub = totals(rows);
              return (
                <Fragment key={c.no}>
                  <tr className="bg-secondary">
                    <th colSpan={3} className="px-3 py-1.5 text-left text-xs font-semibold text-muted-foreground md:px-4">
                      <span className="tracking-label uppercase">
                        Клас {c.no} · {c.name}
                      </span>
                    </th>
                  </tr>
                  {rows.map((r) => (
                    <tr key={r.code} className="cursor-pointer border-b hover:bg-secondary" onClick={() => onGo('journal', { v: 'C', a: r.code })}>
                      <td className="px-3 py-2 md:px-4">
                        <span className="font-semibold tabular-nums">{r.code}</span> <span className="block truncate text-xs text-muted-foreground md:inline md:text-sm">{accountName(r.code)}</span>
                      </td>
                      <td className="py-2 pr-3 text-right">
                        <Money cents={d(r)} blankZero />
                      </td>
                      <td className="py-2 pr-3 text-right md:pr-4">
                        <Money cents={k(r)} blankZero />
                      </td>
                    </tr>
                  ))}
                  <tr className="border-b text-xs font-semibold">
                    <td className="px-3 py-1.5 text-muted-foreground md:px-4">Общо клас {c.no}</td>
                    <td className="py-1.5 pr-3 text-right">
                      <Money cents={d(sub)} blankZero />
                    </td>
                    <td className="py-1.5 pr-3 text-right md:pr-4">
                      <Money cents={k(sub)} blankZero />
                    </td>
                  </tr>
                </Fragment>
              );
            })}
            <tr className="bg-primary-soft font-semibold">
              <td className="px-3 py-2.5 md:px-4">Общо</td>
              <td className="py-2.5 pr-3 text-right">
                <Money cents={d(total)} />
              </td>
              <td className="py-2.5 pr-3 text-right md:pr-4">
                <Money cents={k(total)} />
              </td>
            </tr>
          </tbody>
        </table>
      </Panel>
      <p className={cn('px-1 text-sm font-medium', d(total) === k(total) ? 'text-success' : 'text-destructive')}>
        {d(total) === k(total) ? 'Дебитът е равен на кредита.' : 'Дебитът не е равен на кредита.'}
      </p>
    </div>
  );
}
