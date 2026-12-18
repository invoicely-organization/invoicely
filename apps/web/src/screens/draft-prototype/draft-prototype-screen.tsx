/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway („Черновата показва своята фирма накратко и банковата сметка, която може да се смени“).
// The draft panel of a sales invoice with fake data and no api: three ways to show the own company above the
// counterparty and the bank account the document is paid to. ?v=A|B|C picks the variant, ?state=full|noAddress|noAccount
// the data of the company. The lines, the totals and „Издай“ are a still copy of draft-form.tsx, only for context.
import { useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronDown, Plus, Trash2, TriangleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { CurrencySelect } from '../../components/currency-select';
import { DecimalInput } from '../../components/decimal-input';
import { FormField } from '../../components/form-field';
import { IconButton } from '../../components/icon-button';
import { Input } from '../../components/input';
import { PrototypeSwitcher } from '../../components/prototype-switcher';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';

type PaymentMethod = 'bank_transfer' | 'cash' | 'card';
type DataState = 'full' | 'noAddress' | 'noAccount';

interface BankAccount {
  readonly id: string;
  readonly bankName: string;
  readonly iban: string;
  readonly currency: string;
  readonly isDefault: boolean;
}

interface Issuer {
  readonly name: string;
  readonly address: string | null;
  readonly eik: string;
  readonly vatNumber: string | null;
}

const VARIANTS = [
  { key: 'A', name: 'две карти, сметката в „Промени“' },
  { key: 'B', name: '„От / До“ и ред за сметката' },
  { key: 'C', name: 'фирмата свита, плащането отделно' },
] as const;

const STATES: readonly { readonly key: DataState; readonly name: string }[] = [
  { key: 'full', name: 'всичко има' },
  { key: 'noAddress', name: 'без адрес' },
  { key: 'noAccount', name: 'без сметка' },
];

const ACCOUNTS: readonly BankAccount[] = [
  { id: 'a-eur', bankName: 'Банка ДСК', iban: 'BG80STSA93000012345678', currency: 'EUR', isDefault: true },
  { id: 'a-usd', bankName: 'УниКредит Булбанк', iban: 'BG18UNCR70001523456789', currency: 'USD', isDefault: false },
];

const COUNTERPARTY = {
  name: 'ДСВ Технолоджис ЕООД',
  address: 'ул. Марагидик 19, ет. 2, офис 1, 8000 Бургас',
  numbers: 'ЕИК 206510866 · ДДС BG206510866',
};

const PAYMENT_NAMES: Record<PaymentMethod, string> = { bank_transfer: 'По банка', cash: 'В брой', card: 'С карта' };

function issuerOf(state: DataState): Issuer {
  return {
    name: 'Фючър Екс ЕООД',
    address: state === 'noAddress' ? null : 'ул. Брезите 12, 7000 Русе',
    eik: '208324668',
    vatNumber: 'BG208324668',
  };
}

// The IBAN in groups of four, as it is printed.
function groupedIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}

// „ДСК · …5678“: the short name of an account in a line that has no room for the whole IBAN.
function shortAccount(account: BankAccount): string {
  return `${account.bankName} · …${account.iban.slice(-4)}`;
}

function Separator() {
  return <span aria-hidden="true">{' · '}</span>;
}

// The link that leads to where the data is fixed. In the prototype it goes nowhere.
function FixLink({ children }: { readonly children: string }) {
  return (
    <a href="#" className="font-medium text-foreground underline decoration-border decoration-2 underline-offset-4" onClick={(e) => e.preventDefault()}>
      {children}
    </a>
  );
}

function MissingAddress() {
  return (
    <p className="mt-1 flex items-start gap-1.5 text-warning">
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 wrap-break-word">
        Липсва адрес: улица, град, пощенски код. Фактурата трябва да го носи. <FixLink>Попълни в „Фирмата → Данни“</FixLink>
      </span>
    </p>
  );
}

function NoAccount() {
  return (
    <p className="flex items-start gap-1.5 text-sm text-warning">
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 wrap-break-word">
        Фирмата няма банкова сметка, а документът е „По банка“: контрагентът няма да знае къде да плати. <FixLink>Добави сметка в „Банкови сметки“</FixLink> или
        смени начина на плащане.
      </span>
    </p>
  );
}

// The choice of the account: the bank, the end of the IBAN and the currency in the list, the whole IBAN under it.
function AccountSelect({ accounts, value, onChange }: { readonly accounts: readonly BankAccount[]; readonly value: string; readonly onChange: (id: string) => void }) {
  return (
    <FormField name="bankAccountId" label="Банкова сметка">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {accounts.map((account) => (
            <SelectItem key={account.id} value={account.id}>
              {`${shortAccount(account)} · ${account.currency}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

// „Плащане в долари по сметка в евро“: allowed, but said, so it is a choice and not a slip.
function CurrencyNote({ account, currency }: { readonly account: BankAccount; readonly currency: string }) {
  if (account.currency === currency) return null;
  return (
    <p className="text-sm text-muted-foreground">
      Сметката е в {account.currency}, документът в {currency}. Банката ще превалутира плащането.
    </p>
  );
}

function IbanLine({ account }: { readonly account: BankAccount }) {
  return (
    <p className="text-sm text-muted-foreground wrap-break-word tabular-nums">
      IBAN {groupedIban(account.iban)} · {account.currency}
    </p>
  );
}

// The card of the counterparty as in draft-counterparty.tsx, with an optional label above the name.
function CounterpartyCard({ label }: { readonly label?: string }) {
  return (
    <button
      type="button"
      className="flex w-full items-start justify-between gap-3 rounded-xl bg-secondary p-3 text-left text-sm outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="min-w-0">
        {label !== undefined && <span className="block text-xs font-semibold tracking-label text-muted-foreground uppercase">{label}</span>}
        <span className="block font-semibold wrap-break-word">{COUNTERPARTY.name}</span>
        <span className="block text-muted-foreground wrap-break-word">{COUNTERPARTY.address}</span>
        <span className="block text-muted-foreground wrap-break-word">{COUNTERPARTY.numbers}</span>
      </span>
      <span className="shrink-0 font-medium underline decoration-border decoration-2 underline-offset-4">Промени</span>
    </button>
  );
}

// The own company, short: name, address, ЕИК and ДДС number; what the document needs and the company lacks is said.
function IssuerLines({ issuer }: { readonly issuer: Issuer }) {
  return (
    <>
      <p className="font-semibold wrap-break-word">{issuer.name}</p>
      {issuer.address !== null && <p className="text-muted-foreground wrap-break-word">{issuer.address}</p>}
      <p className="text-muted-foreground wrap-break-word">
        ЕИК {issuer.eik}
        {issuer.vatNumber !== null && (
          <>
            <Separator />
            ДДС {issuer.vatNumber}
          </>
        )}
      </p>
      {issuer.address === null && <MissingAddress />}
    </>
  );
}

interface PanelState {
  readonly state: DataState;
  readonly issuer: Issuer;
  readonly accounts: readonly BankAccount[];
  readonly account: BankAccount | null;
  readonly setAccountId: (id: string) => void;
  readonly payment: PaymentMethod;
  readonly setPayment: (p: PaymentMethod) => void;
  readonly currency: string;
  readonly setCurrency: (c: string) => void;
}

function PaymentSelect({ value, onChange }: { readonly value: PaymentMethod; readonly onChange: (p: PaymentMethod) => void }) {
  return (
    <FormField name="paymentMethod" label="Начин на плащане">
      <Select value={value} onValueChange={(v) => onChange(v as PaymentMethod)}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(PAYMENT_NAMES) as PaymentMethod[]).map((p) => (
            <SelectItem key={p} value={p}>
              {PAYMENT_NAMES[p]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

// The row „Дата · По банка · падеж · EUR“ and what it opens. `withAccount`: the account is chosen inside it (A);
// without `withPayment` the payment is not in it, because it has a section of its own (C).
function DetailsRow({ p, withAccount, withPayment = true }: { readonly p: PanelState; readonly withAccount: boolean; readonly withPayment?: boolean }) {
  const [open, setOpen] = useState(false);
  const parts = withPayment ? ['Дата 18.12.2026', PAYMENT_NAMES[p.payment]] : ['Дата 18.12.2026'];
  if (withAccount && p.payment === 'bank_transfer' && p.account !== null) parts.push(shortAccount(p.account));
  parts.push('падеж 01.01.2027', p.currency);
  const missing = withAccount && p.payment === 'bank_transfer' && p.account === null;
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-secondary p-3">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-baseline justify-between gap-3 rounded-xs text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 text-muted-foreground wrap-break-word">{parts.join(' · ')}</span>
        <span className="shrink-0 font-medium underline decoration-border decoration-2 underline-offset-4">{open ? 'Скрий' : 'Промени'}</span>
      </button>
      {missing && !open && <NoAccount />}
      {open && (
        <div className="@container">
          <div className="grid grid-cols-1 gap-3 *:min-w-0 @sm:grid-cols-2">
            <FormField name="issueDate" label="Дата на издаване">
              <Input value="18.12.2026" readOnly />
            </FormField>
            <FormField name="taxEventDate" label="Данъчно събитие">
              <Input value="18.12.2026" readOnly />
            </FormField>
            {withPayment && <PaymentSelect value={p.payment} onChange={p.setPayment} />}
            <FormField name="dueDate" label="Падеж">
              <Input value="01.01.2027" readOnly />
            </FormField>
            <FormField name="currency" label="Валута">
              <CurrencySelect value={p.currency} onChange={p.setCurrency} />
            </FormField>
            <FormField name="number" label="Номер">
              <Input value="0000000001" readOnly />
            </FormField>
            {withAccount && p.payment === 'bank_transfer' && (
              <div className="flex flex-col gap-1 @sm:col-span-2">
                {p.account === null ? (
                  <NoAccount />
                ) : (
                  <>
                    <AccountSelect accounts={p.accounts} value={p.account.id} onChange={p.setAccountId} />
                    <IbanLine account={p.account} />
                    <CurrencyNote account={p.account} currency={p.currency} />
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Variant A: the own company is a quiet card of its own above the counterparty („От“ / „До“); the account is one more
// field in „Промени“, and its short name is in the summary row.
function TopA({ p }: { readonly p: PanelState }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-xl border p-3 text-sm">
        <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">От</p>
        <IssuerLines issuer={p.issuer} />
      </div>
      <CounterpartyCard label="До" />
    </div>
  );
}

// Variant B: one block „От / До“, side by side where the panel is wide and one under the other on a phone; the account
// is a row of its own under it, like the counterparty: what is chosen, with „Промени“.
function TopB({ p }: { readonly p: PanelState }) {
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-2 *:min-w-0 @lg:grid-cols-2">
        <div className="rounded-xl border p-3 text-sm">
          <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">От</p>
          <IssuerLines issuer={p.issuer} />
        </div>
        <CounterpartyCard label="До" />
      </div>
    </div>
  );
}

function AccountRowB({ p }: { readonly p: PanelState }) {
  const [open, setOpen] = useState(false);
  if (p.payment !== 'bank_transfer') return null;
  if (p.account === null) {
    return (
      <div className="rounded-xl bg-secondary p-3">
        <NoAccount />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-secondary p-3 text-sm">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 rounded-xs text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0">
          <span className="block text-xs font-semibold tracking-label text-muted-foreground uppercase">Плаща се по сметка</span>
          <span className="block font-semibold wrap-break-word">{p.account.bankName}</span>
          <span className="block text-muted-foreground wrap-break-word tabular-nums">
            {groupedIban(p.account.iban)} · {p.account.currency}
          </span>
        </span>
        {p.accounts.length > 1 && <span className="shrink-0 font-medium underline decoration-border decoration-2 underline-offset-4">{open ? 'Скрий' : 'Промени'}</span>}
      </button>
      {open && <AccountSelect accounts={p.accounts} value={p.account.id} onChange={(id) => (p.setAccountId(id), setOpen(false))} />}
      <CurrencyNote account={p.account} currency={p.currency} />
    </div>
  );
}

// Variant C: the own company is one line under the number, which opens to the whole card; the payment is a section of
// its own above the sums, with every account of the company as a choice to tap.
function TopC({ p }: { readonly p: PanelState }) {
  const [open, setOpen] = useState(p.issuer.address === null);
  return (
    <div className="text-sm">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded-xs text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 truncate">
          От <span className="font-semibold text-foreground">{p.issuer.name}</span>
          <Separator />
          ЕИК {p.issuer.eik}
          {p.issuer.vatNumber !== null && (
            <>
              <Separator />
              {p.issuer.vatNumber}
            </>
          )}
        </span>
        {p.issuer.address === null && <TriangleAlertIcon aria-label="Липсват данни" className="size-4 shrink-0 text-warning" />}
        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-2 rounded-xl border p-3">
          <IssuerLines issuer={p.issuer} />
        </div>
      )}
    </div>
  );
}

function PaymentC({ p }: { readonly p: PanelState }) {
  return (
    <section aria-label="Плащане" className="flex flex-col gap-3">
      <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">Плащане</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(PAYMENT_NAMES) as PaymentMethod[]).map((m) => (
          <Button key={m} type="button" size="sm" variant={p.payment === m ? 'default' : 'outline'} aria-pressed={p.payment === m} onClick={() => p.setPayment(m)}>
            {PAYMENT_NAMES[m]}
          </Button>
        ))}
      </div>
      {p.payment === 'bank_transfer' &&
        (p.account === null ? (
          <NoAccount />
        ) : (
          <div role="radiogroup" aria-label="Банкова сметка" className="flex flex-col gap-2">
            {p.accounts.map((account) => {
              const chosen = account.id === p.account?.id;
              return (
                <button
                  key={account.id}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  onClick={() => p.setAccountId(account.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${chosen ? 'border-foreground bg-secondary' : 'hover:bg-secondary'}`}
                >
                  <span aria-hidden="true" className={`mt-1 size-3.5 shrink-0 rounded-full border-2 ${chosen ? 'border-foreground bg-foreground' : 'border-input'}`} />
                  <span className="min-w-0">
                    <span className="block font-semibold wrap-break-word">
                      {account.bankName} · {account.currency}
                    </span>
                    <span className="block text-muted-foreground wrap-break-word tabular-nums">{groupedIban(account.iban)}</span>
                  </span>
                </button>
              );
            })}
            {p.account !== null && <CurrencyNote account={p.account} currency={p.currency} />}
          </div>
        ))}
    </section>
  );
}

// A still line of the draft, only for context.
function StillLine() {
  const [quantity, setQuantity] = useState<string | null>('23');
  const [price, setPrice] = useState<string | null>('290');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-1">
        <div className="min-w-0 flex-1">
          <FormField name="lines.0.description" label="Продукт или услуга">
            <Input value="Frontend Developer" readOnly />
          </FormField>
        </div>
        <IconButton label="Махни ред 1" icon={Trash2} onClick={() => undefined} />
      </div>
      <div className="grid grid-cols-12 gap-2 *:min-w-0">
        <div className="col-span-3">
          <FormField name="lines.0.quantity" label="К-во">
            <DecimalInput value={quantity} onChange={setQuantity} />
          </FormField>
        </div>
        <div className="col-span-4">
          <FormField name="lines.0.unit" label="Мярка">
            <Input value="ден" readOnly />
          </FormField>
        </div>
        <div className="col-span-5">
          <FormField name="lines.0.unitPrice" label="Единична цена">
            <DecimalInput value={price} onChange={setPrice} />
          </FormField>
        </div>
      </div>
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <FormField name="lines.0.vat" label="ДДС">
            <Input value="20 %" readOnly />
          </FormField>
        </div>
        <p className="flex h-10 shrink-0 items-center font-semibold whitespace-nowrap tabular-nums">6 670,00 €</p>
      </div>
      <Button type="button" variant="outline" size="sm" className="self-start">
        <Plus aria-hidden="true" />
        Ред
      </Button>
    </div>
  );
}

function StillTotals() {
  return (
    <dl className="flex flex-col gap-1 rounded-xl bg-secondary p-3 text-sm">
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">Основа 20 %</dt>
        <dd className="tabular-nums">6 670,00 €</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">ДДС 20 %</dt>
        <dd className="tabular-nums">1 334,00 €</dd>
      </div>
      <div className="flex justify-between gap-3 border-t pt-2 text-base font-semibold">
        <dt>За плащане</dt>
        <dd className="tabular-nums">8 004,00 €</dd>
      </div>
    </dl>
  );
}

// What remains before „Издай“, from the state of the company and of the payment.
function remains(p: PanelState): string[] {
  const out: string[] = [];
  if (p.issuer.address === null) out.push('На фирмата липсват данни за документа: улица, град, пощенски код.');
  if (p.payment === 'bank_transfer' && p.account === null) out.push('Плащане „По банка“ без банкова сметка: добави сметка или смени начина на плащане.');
  return out;
}

function Panel({ variant, p }: { readonly variant: string; readonly p: PanelState }) {
  const left = remains(p);
  return (
    <section aria-label="Документ" className="flex flex-col gap-4 rounded-3xl bg-card p-card">
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">
          Фактура <span className="rounded-full bg-secondary px-2 py-0.5">Чернова</span>
        </p>
        <h2 className="text-lg font-bold tabular-nums">0000000001</h2>
        {variant === 'C' && <TopC p={p} />}
      </div>
      {variant === 'A' && <TopA p={p} />}
      {variant === 'B' && <TopB p={p} />}
      {variant === 'C' && <CounterpartyCard />}
      <StillLine />
      <DetailsRow p={p} withAccount={variant === 'A'} withPayment={variant !== 'C'} />
      {variant === 'B' && <AccountRowB p={p} />}
      {variant === 'C' && <PaymentC p={p} />}
      <StillTotals />
      {left.length > 0 && (
        <div className="text-sm text-warning">
          <p className="font-semibold">Остава:</p>
          <ul className="list-disc pl-5">
            {left.map((text) => (
              <li key={text} className="wrap-break-word">
                {text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button type="button" className="flex-1" disabled={left.length > 0}>
          Издай
        </Button>
        <Button type="button" variant="ghost">
          Изтрий
        </Button>
      </div>
    </section>
  );
}

export function DraftPrototypeScreen() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const variant = VARIANTS.some((v) => v.key === search.v) ? (search.v as string) : 'A';
  const state = STATES.find((s) => s.key === search.state)?.key ?? 'full';
  const [payment, setPayment] = useState<PaymentMethod>('bank_transfer');
  const [currency, setCurrency] = useState('EUR');
  const [accountId, setAccountId] = useState(ACCOUNTS.find((a) => a.isDefault)?.id ?? '');
  const accounts = state === 'noAccount' ? [] : ACCOUNTS;
  const p: PanelState = {
    state,
    issuer: issuerOf(state),
    accounts,
    account: accounts.find((a) => a.id === accountId) ?? null,
    setAccountId,
    payment,
    setPayment,
    currency,
    // A new currency takes the account in that currency, if the company has one; the person may change it after.
    setCurrency: (c) => {
      setCurrency(c);
      const same = accounts.find((a) => a.currency === c);
      if (same !== undefined) setAccountId(same.id);
    },
  };
  const go = (next: { v?: string; state?: string }): void => void navigate({ to: '/prototype/chernova', search: { v: variant, state, ...next } as never });

  return (
    <div className="min-h-dvh bg-canvas px-3 py-6 pb-28 md:px-8">
      <div className="mx-auto flex max-w-[40rem] flex-col gap-4">
        <Alert>
          <AlertDescription>Прототип: данните са измислени, нищо не се записва. Стрелките долу сменят варианта, бутоните — данните на фирмата.</AlertDescription>
        </Alert>
        <Panel key={`${variant}-${state}`} variant={variant} p={p} />
      </div>
      <PrototypeSwitcher variants={VARIANTS} current={variant} onChange={(v) => go({ v })}>
        {STATES.map((s) => (
          <button key={s.key} type="button" className={`rounded-full px-2 py-1 ${s.key === state ? 'bg-white text-black' : 'hover:bg-white/15'}`} onClick={() => go({ state: s.key })}>
            {s.name}
          </button>
        ))}
      </PrototypeSwitcher>
    </div>
  );
}
