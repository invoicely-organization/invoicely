/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway: „Сметкоплан“, the individual chart of accounts of the company (ЗСч чл. 11, ал. 1, т. 5 и
// чл. 16, ал. 1, т. 1: the manager approves it). Invoicely starts every company from the same template, built on the
// old national chart; each account carries the account of НАП's nomenclature it goes to in SAF-T.
//   A  A tree by classes: synthetic accounts, their analytical accounts under them; a click opens the account.
//   B  One flat table with a search, the classes as filters and „Само ползваните“; a new account in the last row.
//   C  No chart at first sight: „Къде отива всичко“ in plain words (a service sold → 703, rent → 602-01, …), the rules
//      the proposals of „Осчетоводяване“ come from, each one changeable; the whole chart is one link away.
import { Fragment, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Lock, Plus } from 'lucide-react';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { Input } from '../../components/input';
import { SearchField } from '../../components/search-field';
import { StatusBadge } from '../../components/status-badge';
import { cn } from '../../components/utils';
import type { VariantProps } from './accounting-prototype-screen';
import { ACCOUNTS, CLASSES, KIND_NAME, POSTABLE, turnover, useBooks, type Account } from './data';
import { Money, Panel } from './ui';

function useBalances(): (code: string) => number {
  const { entries } = useBooks();
  const rows = turnover(entries, false);
  return (code) => rows.filter((r) => r.code === code || ACCOUNTS.find((a) => a.code === r.code)?.parent === code).reduce((s, r) => s + r.closeD - r.closeK, 0);
}

function Approved() {
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
      <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        Индивидуалният сметкоплан на Фирма А ЕООД, утвърден от управителя на 01.01.2026 г. Използвана сметка не се трие, а се спира.
      </span>
    </p>
  );
}

function AccountCard({ a, balance, onClose }: { readonly a: Account; readonly balance: number; readonly onClose?: () => void }) {
  const kids = ACCOUNTS.filter((x) => x.parent === a.code);
  const rules = RULES.flatMap((g) => g.rules).filter((r) => r.account === a.code);
  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-2xl font-semibold tabular-nums">{a.code}</p>
          <p className="font-medium">{a.name}</p>
        </div>
        {onClose !== undefined && (
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Затвори
          </Button>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">Вид</dt>
        <dd>{KIND_NAME[a.kind]}</dd>
        <dt className="text-muted-foreground">В SAF-T</dt>
        <dd className="tabular-nums">{a.saft}</dd>
        <dt className="text-muted-foreground">Аналитичност</dt>
        <dd>{a.analytics !== undefined ? `по ${a.analytics}` : kids.length > 0 ? `${String(kids.length)} аналитични сметки` : 'няма'}</dd>
        <dt className="text-muted-foreground">Салдо 31.12</dt>
        <dd>
          <Money cents={Math.abs(balance)} /> {balance === 0 ? '' : balance > 0 ? 'Дт' : 'Кт'}
        </dd>
      </dl>
      {rules.length > 0 && (
        <div className="text-sm">
          <p className="mb-1 text-xs font-semibold text-muted-foreground">Invoicely я предлага за</p>
          <ul className="list-disc pl-5">
            {rules.map((r) => (
              <li key={r.what}>{r.what}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline">
          <Plus aria-hidden="true" /> Аналитична сметка
        </Button>
        <Button type="button" size="sm" variant="outline">
          Промени
        </Button>
        <Button type="button" size="sm" variant="ghost">
          Спри
        </Button>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ A ------------------------------------------------------------------ */

export function AccountsA() {
  const balance = useBalances();
  const [openClasses, setOpenClasses] = useState<readonly number[]>([4, 6]);
  const [openAcc, setOpenAcc] = useState<readonly string[]>(['602']);
  const [selected, setSelected] = useState<string | null>('602-01');
  const sel = ACCOUNTS.find((a) => a.code === selected);
  const toggle = <T,>(list: readonly T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <Approved />
        <Button type="button">
          <Plus aria-hidden="true" /> Нова сметка
        </Button>
      </Panel>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <Panel className="min-w-0 flex-1 p-1 md:p-2">
          <ul>
            {CLASSES.map((c) => {
              const open = openClasses.includes(c.no);
              const syn = ACCOUNTS.filter((a) => a.parent === undefined && a.code.startsWith(String(c.no)));
              return (
                <li key={c.no}>
                  <button type="button" aria-expanded={open} onClick={() => setOpenClasses(toggle(openClasses, c.no))} className="flex w-full items-center gap-2 rounded-xl px-2 py-2.5 text-left font-semibold hover:bg-secondary">
                    {open ? <ChevronDown aria-hidden="true" className="size-4" /> : <ChevronRight aria-hidden="true" className="size-4" />}
                    <span className="min-w-0 flex-1">
                      Клас {c.no} · {c.name}
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">{syn.length}</span>
                  </button>
                  {open && (
                    <ul className="pb-1 pl-4">
                      {syn.map((a) => {
                        const kids = ACCOUNTS.filter((x) => x.parent === a.code);
                        const expanded = openAcc.includes(a.code);
                        return (
                          <li key={a.code}>
                            <div className={cn('flex items-center gap-1 rounded-xl hover:bg-secondary', selected === a.code && 'bg-primary-soft hover:bg-primary-soft')}>
                              {kids.length > 0 ? (
                                <button type="button" aria-label={expanded ? 'Свий' : 'Разгъни'} onClick={() => setOpenAcc(toggle(openAcc, a.code))} className="p-2">
                                  {expanded ? <ChevronDown aria-hidden="true" className="size-4" /> : <ChevronRight aria-hidden="true" className="size-4" />}
                                </button>
                              ) : (
                                <span className="w-8" />
                              )}
                              <button type="button" onClick={() => setSelected(a.code)} className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-2 text-left text-sm">
                                <span className="w-12 shrink-0 font-semibold tabular-nums">{a.code}</span>
                                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                                {a.analytics !== undefined && <span className="hidden text-xs text-muted-foreground sm:inline">по {a.analytics}</span>}
                              </button>
                            </div>
                            {expanded && (
                              <ul className="pl-8">
                                {kids.map((k) => (
                                  <li key={k.code}>
                                    <button type="button" onClick={() => setSelected(k.code)} className={cn('flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm hover:bg-secondary', selected === k.code && 'bg-primary-soft hover:bg-primary-soft')}>
                                      <span className="w-14 shrink-0 font-semibold tabular-nums">{k.code}</span>
                                      <span className="min-w-0 flex-1 truncate">{k.name}</span>
                                      {k.own === true && <StatusBadge tone="neutral" label="своя" />}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
        {sel !== undefined && (
          <div className="lg:sticky lg:top-4 lg:w-96 lg:shrink-0">
            <AccountCard a={sel} balance={balance(sel.code)} onClose={() => setSelected(null)} />
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ B ------------------------------------------------------------------ */

export function AccountsB() {
  const balance = useBalances();
  const { entries } = useBooks();
  const [q, setQ] = useState('');
  const [cls, setCls] = useState<number | null>(null);
  const [used, setUsed] = useState(false);
  const usedCodes = new Set(turnover(entries, false).map((r) => r.code));
  const isUsed = (a: Account) => usedCodes.has(a.code) || ACCOUNTS.some((x) => x.parent === a.code && usedCodes.has(x.code));
  const rows = ACCOUNTS.filter((a) => (cls === null || a.code.startsWith(String(cls))) && (!used || isUsed(a)) && (q === '' || `${a.code} ${a.name} ${a.saft}`.toLocaleLowerCase('bg').includes(q.toLocaleLowerCase('bg'))));

  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-col gap-3">
        <Approved />
        <SearchField label="Търси по номер, име или код в SAF-T" clearLabel="Изчисти" defaultValue={q} onSearch={(t) => setQ(t.trim())} />
        <div className="flex flex-wrap gap-1.5">
          <FilterChip pressed={cls === null} onClick={() => setCls(null)}>
            Всички
          </FilterChip>
          {CLASSES.map((c) => (
            <FilterChip key={c.no} pressed={cls === c.no} onClick={() => setCls(cls === c.no ? null : c.no)}>
              Клас {c.no}
            </FilterChip>
          ))}
          <FilterChip pressed={used} onClick={() => setUsed(!used)}>
            Само ползваните
          </FilterChip>
        </div>
      </Panel>
      <Panel className="@container p-0 md:p-0">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="w-20 px-3 py-2.5 font-medium md:px-4">Номер</th>
              <th className="py-2.5 pr-3 font-medium">Име</th>
              <th className="py-2.5 pr-3 font-medium @max-2xl:hidden">Вид</th>
              <th className="py-2.5 pr-3 font-medium @max-2xl:hidden">SAF-T</th>
              <th className="py-2.5 pr-3 text-right font-medium md:pr-4">Салдо 31.12</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const b = balance(a.code);
              return (
                <tr key={a.code} className="border-b align-top hover:bg-secondary">
                  <td className={cn('whitespace-nowrap px-3 py-2 font-semibold tabular-nums md:px-4', a.parent !== undefined && 'pl-5 font-normal md:pl-7')}>{a.code}</td>
                  <td className="py-2 pr-3">
                    {a.name}
                    {a.analytics !== undefined && <span className="block text-xs text-muted-foreground">по {a.analytics}</span>}
                    <span className="block text-xs text-muted-foreground @2xl:hidden">
                      {KIND_NAME[a.kind]} · SAF-T {a.saft}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-muted-foreground @max-2xl:hidden">{KIND_NAME[a.kind]}</td>
                  <td className="py-2 pr-3 tabular-nums @max-2xl:hidden">{a.saft}</td>
                  <td className="py-2 pr-3 text-right md:pr-4">
                    {b === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <>
                        <Money cents={Math.abs(b)} /> <span className="text-xs text-muted-foreground">{b > 0 ? 'Дт' : 'Кт'}</span>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2 border-t p-3 md:grid-cols-[6rem_minmax(0,1fr)_10rem_auto] md:px-4">
          <Input placeholder="602-05" aria-label="Номер на новата сметка" />
          <Input placeholder="Име на новата сметка" aria-label="Име на новата сметка" />
          <select aria-label="Код в SAF-T" className="col-span-2 h-10 rounded-md border border-input bg-background px-2 text-base md:col-span-1 md:text-sm" defaultValue="">
            <option value="">Код в SAF-T…</option>
            {['60201', '60202', '60203', '60204', '60205', '60206', '60207', '60208', '60209', '60210', '60211', '60212'].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <Button type="button" className="col-span-2 md:col-span-1">
            <Plus aria-hidden="true" /> Добави
          </Button>
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ C ------------------------------------------------------------------ */

interface Rule {
  readonly what: string;
  readonly account: string;
  readonly hint?: string;
}
const RULES: readonly { readonly group: string; readonly rules: readonly Rule[] }[] = [
  {
    group: 'Продажби',
    rules: [
      { what: 'Продадена услуга', account: '703', hint: 'продукт, отбелязан като услуга' },
      { what: 'Продадена стока', account: '702', hint: 'себестойността идва със „Склад“' },
      { what: 'Вземане от клиент', account: '411', hint: 'по контрагент' },
    ],
  },
  {
    group: 'Разходи',
    rules: [
      { what: 'Ток, вода, консумативи', account: '601-01' },
      { what: 'Горива', account: '601-02' },
      { what: 'Наем', account: '602-01' },
      { what: 'Счетоводни и правни услуги', account: '602-02' },
      { what: 'Софтуер и абонаменти', account: '602-03' },
      { what: 'Телефон и интернет', account: '602-04' },
      { what: 'Техника над прага от 700 €', account: '203', hint: 'дълготраен актив' },
      { what: 'Задължение към доставчик', account: '401', hint: 'по контрагент' },
    ],
  },
  {
    group: 'ДДС',
    rules: [
      { what: 'ДДС на продажбите', account: '4532' },
      { what: 'ДДС на покупките с право на кредит', account: '4531' },
      { what: 'ДДС за внасяне след декларацията', account: '4538' },
    ],
  },
  {
    group: 'Пари',
    rules: [
      { what: 'УниКредит Булбанк, EUR', account: '503', hint: 'банковата сметка от „Банкови сметки“' },
      { what: 'В брой', account: '501' },
    ],
  },
  {
    group: 'За отделен контрагент',
    rules: [
      { what: '„Счетоводна кантора Иванова“ ЕООД', account: '602-02', hint: 'научено от предишни разходи' },
      { what: 'Google Ireland Ltd', account: '602-03', hint: 'научено от предишни разходи' },
    ],
  },
];

export function AccountsC({ onGo }: VariantProps) {
  const [changed, setChanged] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const name = (code: string) => ACCOUNTS.find((a) => a.code === code)?.name ?? code;
  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-col gap-2">
        <p className="font-semibold">Къде отива всичко</p>
        <p className="text-sm text-muted-foreground">
          От тези правила Invoicely предлага статията на всяка фактура и всеки разход. Промяната важи за новите документи; вече осчетоводените не се пипат.
        </p>
      </Panel>
      {RULES.map((g) => (
        <section key={g.group} className="flex flex-col gap-1.5">
          <h2 className="px-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">{g.group}</h2>
          <Panel className="p-0 md:p-0">
            <ul>
              {g.rules.map((r) => {
                const acc = changed[r.what] ?? r.account;
                const edit = editing === r.what;
                return (
                  <li key={r.what} className="border-b px-3 py-2.5 last:border-0 md:px-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="min-w-0 flex-1 basis-40">
                        <span className="block text-sm font-medium">{r.what}</span>
                        {r.hint !== undefined && <span className="block text-xs text-muted-foreground">{r.hint}</span>}
                      </span>
                      <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground max-sm:hidden" />
                      {edit ? (
                        <select
                          autoFocus
                          value={acc}
                          onChange={(e) => {
                            setChanged({ ...changed, [r.what]: e.target.value });
                            setEditing(null);
                          }}
                          onBlur={() => setEditing(null)}
                          className="h-10 w-full rounded-md border border-input bg-background px-2 text-base sm:w-72 md:text-sm"
                        >
                          {POSTABLE.map((a) => (
                            <option key={a.code} value={a.code}>
                              {a.code} {a.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <button type="button" onClick={() => setEditing(r.what)} className="flex min-w-0 items-center gap-2 rounded-full bg-secondary px-3 py-1.5 text-left text-sm hover:bg-chip sm:w-72">
                          <span className="font-semibold tabular-nums">{acc}</span>
                          <span className="min-w-0 truncate text-muted-foreground">{name(acc)}</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </section>
      ))}
      <Fragment>
        <Button type="button" variant="outline" className="self-start" onClick={() => onGo('accounts', { v: 'B' })}>
          Целият сметкоплан ({ACCOUNTS.length} сметки)
        </Button>
      </Fragment>
    </div>
  );
}
