/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway: „Статии“, the chronological register (ЗСч чл. 11, ал. 1, т. 1).
//   A  The classic register: one row per correspondence Дт–Кт with its sum, the entry number on each row.
//   B  The entry as a whole: one card per entry, its debit and credit lines side by side, where it came from, and
//      „Сторнирай“ (a posted entry is never changed).
//   C  The general ledger card of one account: opening balance, every movement with the corresponding account, the
//      running balance and the closing one; the analytics (a counterparty, a bank account) as a filter.
import { Fragment, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { SearchField } from '../../components/search-field';
import { StatusBadge } from '../../components/status-badge';
import { cn } from '../../components/utils';
import type { VariantProps } from './accounting-prototype-screen';
import { ACCOUNTS, account, accountName, date, OPENING, reverse, useBooks, type Entry, type Line } from './data';
import { AccountRef, EntryT, Money, Panel } from './ui';

type Filter = 'all' | 'sale' | 'expense' | 'manual';
const FILTERS: readonly { readonly key: Filter; readonly name: string }[] = [
  { key: 'all', name: 'Всички' },
  { key: 'sale', name: 'Продажби' },
  { key: 'expense', name: 'Разходи' },
  { key: 'manual', name: 'Ръчни' },
];

/** The correspondences of an entry: each debit line with the credit line it goes against. */
export function pairs(lines: readonly Line[]): readonly { readonly d: Line; readonly k: Line; readonly cents: number }[] {
  const ds = lines.filter((l) => l.side === 'D');
  const ks = lines.filter((l) => l.side === 'K');
  if (ds.length === 1 && ds[0] !== undefined) return ks.map((k) => ({ d: ds[0] as Line, k, cents: k.cents }));
  if (ks.length === 1 && ks[0] !== undefined) return ds.map((d) => ({ d, k: ks[0] as Line, cents: d.cents }));
  return ds.flatMap((d, i) => {
    const k = ks[i];
    return k === undefined ? [] : [{ d, k, cents: d.cents }];
  });
}

function useFiltered(): { entries: readonly Entry[]; bar: React.ReactNode } {
  const { entries } = useBooks();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const shown = entries.filter((e) => (filter === 'all' || e.source === filter) && (q === '' || `${e.document} ${e.counterparty ?? ''} ${e.text} ${e.lines.map((l) => l.account).join(' ')}`.toLocaleLowerCase('bg').includes(q.toLocaleLowerCase('bg'))));
  const bar = (
    <Panel className="flex flex-col gap-3">
      <SearchField label="Търси документ, контрагент или сметка" clearLabel="Изчисти" defaultValue={q} onSearch={(t) => setQ(t.trim())} />
      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((f) => (
          <FilterChip key={f.key} pressed={filter === f.key} count={f.key === 'all' ? entries.length : entries.filter((e) => e.source === f.key).length} onClick={() => setFilter(f.key)}>
            {f.name}
          </FilterChip>
        ))}
        <span className="ml-auto text-sm text-muted-foreground">декември 2026</span>
      </div>
    </Panel>
  );
  return { entries: shown, bar };
}

const SOURCE_BADGE: Record<Entry['how'], { readonly tone: 'neutral' | 'success' | 'warning'; readonly label: string }> = {
  approved: { tone: 'neutral', label: 'Одобрена' },
  auto: { tone: 'success', label: 'Автоматична' },
  manual: { tone: 'warning', label: 'Ръчна' },
};

/* ------------------------------------------------------------------ A ------------------------------------------------------------------ */

export function JournalA({ onGo }: VariantProps) {
  const { entries, bar } = useFiltered();
  const total = entries.flatMap((e) => pairs(e.lines)).reduce((s, p) => s + p.cents, 0);
  return (
    <div className="flex flex-col gap-3">
      {bar}
      <Panel className="overflow-hidden p-0 md:p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-3 py-2.5 font-medium md:px-4">№</th>
                <th className="py-2.5 pr-3 font-medium">Дата</th>
                <th className="py-2.5 pr-3 font-medium">Документ</th>
                <th className="py-2.5 pr-3 font-medium">Дебит</th>
                <th className="py-2.5 pr-3 font-medium">Кредит</th>
                <th className="py-2.5 pr-3 text-right font-medium">Сума, €</th>
                <th className="py-2.5 pr-4 font-medium">Описание</th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-secondary">
                <th colSpan={7} className="px-3 py-1.5 text-xs font-semibold text-muted-foreground md:px-4">
                  <span className="flex justify-between gap-3">
                    <span className="tracking-label uppercase">декември 2026</span>
                    <span>
                      оборот <Money cents={total} />
                    </span>
                  </span>
                </th>
              </tr>
              {entries.map((e) =>
                pairs(e.lines).map((p, i) => (
                  <tr key={`${String(e.no)}-${String(i)}`} className={cn('align-top', i === pairs(e.lines).length - 1 && 'border-b')}>
                    <td className="px-3 py-2 tabular-nums md:px-4">{i === 0 ? e.no : ''}</td>
                    <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{i === 0 ? date(e.date) : ''}</td>
                    <td className="max-w-48 py-2 pr-3">{i === 0 && <span className="block truncate">{e.document}</span>}</td>
                    <td className="py-2 pr-3">
                      <button type="button" className="text-left hover:underline" onClick={() => onGo('journal', { v: 'C', a: p.d.account })}>
                        <AccountRef code={p.d.account} analytic={p.d.analytic} short />
                      </button>
                    </td>
                    <td className="py-2 pr-3">
                      <button type="button" className="text-left hover:underline" onClick={() => onGo('journal', { v: 'C', a: p.k.account })}>
                        <AccountRef code={p.k.account} analytic={p.k.analytic} short />
                      </button>
                    </td>
                    <td className="py-2 pr-3 text-right">
                      <Money cents={p.cents} />
                    </td>
                    <td className="max-w-64 py-2 pr-4 text-muted-foreground">{i === 0 ? <span className="line-clamp-2">{e.text}</span> : ''}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </Panel>
      <p className="px-1 text-xs text-muted-foreground">Сметката в ред води до главната ѝ книга. Таблицата се плъзга настрани на тесен екран.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ B ------------------------------------------------------------------ */

export function JournalB() {
  const { entries, bar } = useFiltered();
  const all = useBooks().entries;
  return (
    <div className="flex flex-col gap-3">
      {bar}
      {[...entries].reverse().map((e) => {
        const reversedBy = all.find((x) => x.reverses === e.no);
        return (
          <Panel key={e.no} className={cn('flex flex-col gap-3', reversedBy !== undefined && 'opacity-60')}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground tabular-nums">
                  Статия {e.no} · {date(e.date)} · {e.document}
                </p>
                <p className="truncate font-semibold">{e.counterparty ?? e.text}</p>
                {e.counterparty !== undefined && <p className="text-sm text-muted-foreground">{e.text}</p>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {e.reverses !== undefined ? <StatusBadge tone="error" label={`Сторно на ${String(e.reverses)}`} /> : <StatusBadge {...SOURCE_BADGE[e.how]} />}
                {reversedBy !== undefined && <StatusBadge tone="error" label={`Сторнирана с ${String(reversedBy.no)}`} />}
              </div>
            </div>
            <EntryT lines={e.lines} />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
              <span>
                {e.how === 'auto' ? 'Осчетоводена от Invoicely' : `${e.how === 'manual' ? 'Написана' : 'Одобрена'} от ${e.by}`}
              </span>
              {e.reverses === undefined && reversedBy === undefined && (
                <Button type="button" size="sm" variant="outline" onClick={() => reverse(e.no)}>
                  <RotateCcw aria-hidden="true" />
                  Сторнирай
                </Button>
              )}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ C ------------------------------------------------------------------ */

export function JournalC({ account: initial, onGo }: VariantProps) {
  const { entries } = useBooks();
  const [code, setCode] = useState(initial !== null && account(initial) !== undefined ? initial : '411');
  const [analytic, setAnalytic] = useState<string | null>(null);
  const acc = account(code);
  const codes = ACCOUNTS.filter((a) => a.code === code || a.parent === code).map((a) => a.code);
  const mine = (l: { readonly account: string; readonly analytic?: string | undefined }) => codes.includes(l.account) && (analytic === null || l.analytic === analytic);

  const analytics = useMemo(() => {
    if (acc?.analytics === undefined) return [];
    const names = [...OPENING.filter((o) => o.account === code).map((o) => o.analytic), ...entries.flatMap((e) => e.lines.filter((l) => l.account === code).map((l) => l.analytic))];
    return [...new Set(names.filter((n): n is string => n !== undefined))].sort((a, b) => a.localeCompare(b, 'bg'));
  }, [acc, code, entries]);

  const opening = OPENING.filter(mine).reduce((s, o) => s + (o.side === 'D' ? o.cents : -o.cents), 0);
  let running = opening;
  const rows = entries.flatMap((e) =>
    pairs(e.lines).flatMap((p) => {
      const out = [];
      if (mine(p.d)) out.push({ e, d: p.cents, k: 0, other: p.k });
      if (mine(p.k)) out.push({ e, d: 0, k: p.cents, other: p.d });
      return out;
    }),
  );
  const sumD = rows.reduce((s, r) => s + r.d, 0);
  const sumK = rows.reduce((s, r) => s + r.k, 0);
  const side = (net: number) => (net === 0 ? '' : net > 0 ? 'Дт' : 'Кт');

  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Сметка
          <select
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setAnalytic(null);
            }}
            className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base hover:border-foreground md:max-w-md md:text-sm"
          >
            {ACCOUNTS.map((a) => (
              <option key={a.code} value={a.code}>
                {a.parent !== undefined ? '\u00a0\u00a0\u00a0' : ''}
                {a.code} {a.name}
              </option>
            ))}
          </select>
        </label>
        {analytics.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <FilterChip pressed={analytic === null} onClick={() => setAnalytic(null)}>
              Всички
            </FilterChip>
            {analytics.map((n) => (
              <FilterChip key={n} pressed={analytic === n} onClick={() => setAnalytic(n)}>
                {n}
              </FilterChip>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Fig label="Начално салдо 01.12" cents={Math.abs(opening)} side={side(opening)} />
        <Fig label="Оборот Дебит" cents={sumD} />
        <Fig label="Оборот Кредит" cents={sumK} />
        <Fig label="Крайно салдо 31.12" cents={Math.abs(opening + sumD - sumK)} side={side(opening + sumD - sumK)} strong />
      </div>

      <Panel className="p-0 md:p-0">
        <p className="border-b px-3 py-2.5 text-sm md:px-4">
          <span className="font-semibold">{code}</span> {accountName(code)}
          {analytic !== null && <span className="text-muted-foreground"> · {analytic}</span>}
        </p>
        {rows.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">Няма движения през декември.</p>}
        <ul>
          {rows.map((r, i) => {
            running += r.d - r.k;
            return (
              <Fragment key={i}>
                <li className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-b px-3 py-2 text-sm last:border-0 md:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)_7rem_7rem_8rem] md:items-center md:px-4">
                  <span className="text-xs text-muted-foreground tabular-nums md:text-sm md:text-foreground">
                    {date(r.e.date)} · №{r.e.no}
                  </span>
                  <span className="text-right md:order-last">
                    <Money cents={Math.abs(running)} /> <span className="text-xs text-muted-foreground">{side(running)}</span>
                  </span>
                  <span className="truncate">{r.e.document}</span>
                  <span className="text-right md:hidden">
                    {r.d !== 0 ? (
                      <>
                        Дт <Money cents={r.d} />
                      </>
                    ) : (
                      <>
                        Кт <Money cents={r.k} />
                      </>
                    )}
                  </span>
                  <button type="button" className="col-span-2 truncate text-left text-xs text-muted-foreground hover:underline md:col-span-1 md:text-sm" onClick={() => setCode(account(r.other.account)?.parent ?? r.other.account)}>
                    срещу {r.other.account} {accountName(r.other.account)}
                  </button>
                  <span className="hidden text-right md:block">
                    <Money cents={r.d} blankZero />
                  </span>
                  <span className="hidden text-right md:block">
                    <Money cents={r.k} blankZero />
                  </span>
                </li>
              </Fragment>
            );
          })}
        </ul>
      </Panel>
      <p className="px-1 text-xs text-muted-foreground">
        Насрещната сметка отваря своята книга.{' '}
        <Button type="button" variant="link" size="inline" onClick={() => onGo('trial-balance', {})}>
          Оборотната ведомост
        </Button>
      </p>
    </div>
  );
}

function Fig({ label, cents, side, strong = false }: { readonly label: string; readonly cents: number; readonly side?: string; readonly strong?: boolean }) {
  return (
    <div className={cn('rounded-2xl bg-card p-3', strong && 'bg-primary-soft')}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-base font-semibold">
        <Money cents={cents} /> {side !== undefined && <span className="text-xs text-muted-foreground">{side}</span>}
      </p>
    </div>
  );
}
