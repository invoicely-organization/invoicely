/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. What the three variants share: the address of the prototype, money and dates as text, the chips
// of a document, the picker of a counterparty, the small fields of a line, the printed document, the UBL file and the
// three sections the variants do not argue about (Контрагенти, Продукти и услуги, Номерация). The layout of the
// invoice screens is in each variant, not here.
import { useState, type ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Check, Download, FileCode2, Search, X } from 'lucide-react';
import { UNITS, type UnitCode } from '@invoicely/shared';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/card';
import { Input } from '../../components/input';
import { PageHeader } from '../../components/page-header';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { cn } from '../../components/utils';
import { countryName } from '../../helpers/countries';
import { unitShortName } from '../../helpers/units';
import {
  KIND_NAME,
  MEANS_CODE,
  MEANS_NAME,
  OWN_IBAN,
  PARTY_KIND_NAME,
  TREATMENTS,
  actions,
  counterpartiesOf,
  docById,
  docsOf,
  gapsOf,
  isOverdue,
  lineNet,
  lookup,
  nextNumber,
  partyOf,
  productsOf,
  supplierOf,
  totalsOf,
  treatmentById,
  useInvoiceWorld,
  type Currency,
  type Doc,
  type Line,
  type Party,
  type PartyKind,
  type World,
} from './invoice-store';

// --- The address ------------------------------------------------------------------------------------------------

export interface InvoiceSearch {
  readonly v?: string;
  readonly frame?: string;
  readonly doc?: string;
  readonly filter?: string;
}

export function useInvoiceNav() {
  const search: InvoiceSearch = useSearch({ strict: false });
  const navigate = useNavigate();
  return {
    v: search.v ?? '3',
    frame: search.frame ?? 'A+',
    doc: search.doc,
    filter: search.filter ?? '',
    go: (patch: InvoiceSearch): void => {
      void navigate({
        to: '/prototype/faktura',
        search: (prev: Record<string, unknown>) => {
          const next: Record<string, string> = {};
          for (const [k, v] of Object.entries({ ...prev, ...patch })) if (typeof v === 'string' && v !== '') next[k] = v;
          return next;
        },
        replace: true,
      });
      window.scrollTo({ top: 0 });
    },
  };
}

// --- Text -------------------------------------------------------------------------------------------------------

const num = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (cents: number, currency: Currency = 'EUR'): string => `${num.format(cents / 100)} ${currency === 'EUR' ? '€' : 'USD'}`;
export const date = (iso: string | undefined): string => (iso === undefined ? '—' : `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`);
export const qtyText = (q: number): string => new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 3 }).format(q);
export const shortNumber = (n: string): string => n.replace(/^0+/, '');

export function docTitle(d: Doc): string {
  return `${KIND_NAME[d.kind]} № ${d.number}`;
}

// The status, the payment and the kind of a document as chips: the axes are not mixed (GLOSSARY).
export function DocChips({ d, kind = false }: { readonly d: Doc; readonly kind?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {kind && d.kind !== 'invoice' && <Badge variant="outline">{KIND_NAME[d.kind]}</Badge>}
      {d.status === 'draft' && <StatusBadge tone="neutral" label="Чернова" />}
      {d.status === 'voided' && <StatusBadge tone="error" label="Анулирана" />}
      {d.status === 'issued' && (d.paid ? <StatusBadge tone="success" label="Платена" /> : isOverdue(d) ? <StatusBadge tone="error" label="Просрочена" /> : <StatusBadge tone="warning" label="Неплатена" />)}
    </span>
  );
}

// The sign of a note: a credit note lowers what is owed.
export const signed = (d: Doc, cents: number): number => (d.kind === 'credit' ? -cents : cents);

// --- Fields -----------------------------------------------------------------------------------------------------

export const fieldClass =
  'h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-lg outline-none hover:border-foreground focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-ring md:text-base aria-invalid:border-destructive';

export function UnitSelect({ value, onChange, className }: { readonly value: UnitCode; readonly onChange: (u: UnitCode) => void; readonly className?: string }) {
  return (
    <select aria-label="Мярка" className={cn(fieldClass, 'px-2', className)} value={value} onChange={(e) => onChange(UNITS.find((u) => u.code === e.target.value)?.code ?? 'H87')}>
      {UNITS.map((u) => (
        <option key={u.code} value={u.code}>
          {u.shortName}
        </option>
      ))}
    </select>
  );
}

export function TreatmentSelect({ value, partyKind, onChange, className }: { readonly value: string; readonly partyKind: PartyKind | undefined; readonly onChange: (t: string) => void; readonly className?: string }) {
  const allowed = TREATMENTS.filter((t) => partyKind === undefined || t.for.includes(partyKind) || t.id === value);
  return (
    <select aria-label="ДДС" className={cn(fieldClass, 'px-2', className)} value={value} onChange={(e) => onChange(e.target.value)}>
      {allowed.map((t) => (
        <option key={t.id} value={t.id}>
          {t.short}
        </option>
      ))}
    </select>
  );
}

// A number typed with a comma or a point.
export function NumberField({ value, onChange, placeholder, className, label }: { readonly value: number | null; readonly onChange: (n: number | null) => void; readonly placeholder?: string; readonly className?: string; readonly label: string }) {
  const [text, setText] = useState(value === null ? '' : String(value).replace('.', ','));
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      className={cn(fieldClass, 'text-right tabular-nums', className)}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value.replace(/\s/g, '').replace(',', '.'));
        onChange(e.target.value.trim() === '' || Number.isNaN(n) ? null : n);
      }}
    />
  );
}

// The description of a line with the products of the company as suggestions; picking one copies its name and unit.
export function DescriptionField({ d, l, className, placeholder = 'Продукт или описание' }: { readonly d: Doc; readonly l: Line; readonly className?: string; readonly placeholder?: string }) {
  const w = useInvoiceWorld();
  const products = productsOf(w, d.companyId).filter((p) => p.active);
  const listId = `products-${d.companyId}`;
  return (
    <>
      <input
        aria-label="Описание"
        list={listId}
        className={cn(fieldClass, className)}
        placeholder={placeholder}
        value={l.description}
        onChange={(e) => {
          const p = products.find((x) => x.name === e.target.value);
          if (p !== undefined) actions.pickProduct(d.id, l.id, p);
          else actions.updateLine(d.id, l.id, { description: e.target.value, productId: undefined, saveProduct: l.productId === undefined ? l.saveProduct : true });
        }}
      />
      <datalist id={listId}>
        {products.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
    </>
  );
}

export function SaveProductToggle({ d, l }: { readonly d: Doc; readonly l: Line }) {
  if (l.productId !== undefined || l.description.trim() === '') return null;
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <input type="checkbox" checked={l.saveProduct} onChange={(e) => actions.updateLine(d.id, l.id, { saveProduct: e.target.checked })} />
      Запази като продукт при издаване
    </label>
  );
}

// --- The counterparty -------------------------------------------------------------------------------------------

export function partyLines(p: Party): readonly string[] {
  return [
    `${p.address}, ${p.city}${p.country === 'BG' ? '' : `, ${countryName(p.country)}`}`,
    [p.eik === undefined ? null : `ЕИК ${p.eik}`, p.vat === undefined ? null : `ДДС № ${p.vat}`].filter(Boolean).join(' · '),
  ].filter((s) => s !== '');
}

// Search the counterparties of the company; or find a new one by ЕИК (Търговски регистър) or by VAT number (VIES); or
// type one from outside the EU or a person by hand.
export function CounterpartyPicker({ d, compact = false, onDone }: { readonly d: Doc; readonly compact?: boolean; readonly onDone?: () => void }) {
  const w = useInvoiceWorld();
  const [q, setQ] = useState('');
  const [manual, setManual] = useState<PartyKind | null>(null);
  const [form, setForm] = useState({ name: '', country: 'US', city: '', address: '' });
  const all = counterpartiesOf(w, d.companyId);
  const s = q.trim().toLowerCase();
  const found = s === '' ? all : all.filter((c) => c.name.toLowerCase().includes(s) || (c.eik ?? '').includes(s) || (c.vat ?? '').toLowerCase().includes(s));
  const fromRegister = found.length === 0 ? lookup(q) : null;

  function pick(cpId: string): void {
    actions.setCounterparty(d.id, cpId);
    setQ('');
    onDone?.();
  }

  if (manual !== null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold">{PARTY_KIND_NAME[manual]}, на ръка</p>
        <Input placeholder={manual === 'person' ? 'Име и фамилия' : 'Име на фирмата'} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <div className="grid gap-2 sm:grid-cols-3">
          {manual === 'world' && <Input aria-label="Държава" placeholder="Държава (US)" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase().slice(0, 2) })} />}
          <Input placeholder="Град" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          <Input className={manual === 'world' ? '' : 'sm:col-span-2'} placeholder="Адрес" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={form.name.trim() === ''}
            onClick={() => {
              pick(actions.addCounterparty(d.companyId, { name: form.name, kind: manual, country: manual === 'world' ? form.country : 'BG', city: form.city, address: form.address }));
              setManual(null);
            }}
          >
            Добави и избери
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setManual(null)}>
            Назад
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
        <Input autoFocus={!compact} className="pl-9" placeholder="Име, ЕИК или ДДС номер (и от ЕС)" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className={cn('flex flex-col gap-0.5 overflow-y-auto', compact ? 'max-h-56' : 'max-h-80')}>
        {found.map((c) => (
          <button key={c.id} type="button" onClick={() => pick(c.id)} className={cn('flex items-start justify-between gap-3 rounded-md px-3 py-2 text-left hover:bg-secondary', c.id === d.counterpartyId && 'bg-primary-soft')}>
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-semibold">{c.name}</span>
              <span className="truncate text-xs text-muted-foreground">{partyLines(c).join(' · ')}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{c.kind === 'bg' ? '' : PARTY_KIND_NAME[c.kind]}</span>
          </button>
        ))}
        {fromRegister !== null && (
          <div className="flex flex-col gap-2 rounded-xl bg-secondary p-3">
            <span className="text-xs font-semibold text-muted-foreground">{fromRegister.kind === 'eu' ? 'Намерен във VIES' : 'Намерен в Търговския регистър'}</span>
            <span className="font-semibold">{fromRegister.name}</span>
            <span className="text-sm text-muted-foreground">{partyLines(fromRegister).join(' · ')}</span>
            <Button size="sm" className="w-fit" onClick={() => pick(actions.addCounterparty(d.companyId, { ...fromRegister, checkedIn: fromRegister.kind === 'eu' ? 'VIES' : 'ТР' }))}>
              Добави и избери
            </Button>
          </div>
        )}
        {found.length === 0 && fromRegister === null && <p className="px-3 py-2 text-sm text-muted-foreground">Няма такъв контрагент. Напиши ЕИК или ДДС номер от ЕС, за да го намерим.</p>}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 border-t pt-2 text-sm">
        <Button variant="link" size="inline" onClick={() => setManual('world')}>
          Фирма извън ЕС
        </Button>
        <Button variant="link" size="inline" onClick={() => setManual('person')}>
          Физическо лице
        </Button>
      </div>
    </div>
  );
}

// --- The printed document ---------------------------------------------------------------------------------------

export function relatedText(w: World, d: Doc): string | null {
  const r = docById(w, d.relatedId);
  if (r === undefined) return null;
  if (d.kind === 'credit' || d.kind === 'debit') return `Към фактура № ${r.number} от ${date(r.issueDate)}`;
  if (d.kind === 'invoice' && r.kind === 'proforma') return `По проформа № ${r.number} от ${date(r.issueDate)}`;
  return null;
}

// The bases, the VAT per rate, the grounds for not charging and, in another currency, the sums in euro.
export function TotalsBlock({ d, className }: { readonly d: Doc; readonly className?: string }) {
  const t = totalsOf(d);
  const bases = [...new Set(t.byRate.map((r) => r.treatment.basis).filter((b) => b !== undefined))];
  return (
    <div className={cn('flex flex-col gap-1 text-sm', className)}>
      {t.byRate.map((r) => (
        <div key={r.treatment.id} className="flex justify-between gap-4">
          <span className="text-muted-foreground">
            Основа {r.treatment.short}
            {r.treatment.rateBp > 0 && <> · ДДС {money(r.vat, d.currency)}</>}
          </span>
          <span className="tabular-nums">{money(r.base, d.currency)}</span>
        </div>
      ))}
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">ДДС</span>
        <span className="tabular-nums">{money(t.vat, d.currency)}</span>
      </div>
      <div className="flex justify-between gap-4 border-t pt-1.5 text-base font-bold">
        <span>За плащане</span>
        <span className="tabular-nums">{money(t.total, d.currency)}</span>
      </div>
      {d.currency !== 'EUR' && (
        <div className="flex justify-between gap-4 text-xs text-muted-foreground">
          <span>{t.rate === null ? 'Курсът на БНБ още не е обявен' : `В евро по курса на БНБ ${String(t.rate).replace('.', ',')} за ${date(d.taxDate)}`}</span>
          <span className="tabular-nums">{t.totalEur === null ? '—' : money(t.totalEur)}</span>
        </div>
      )}
      {bases.map((b) => (
        <p key={b} className="text-xs text-muted-foreground">
          Основание за неначисляване на ДДС: {b}
        </p>
      ))}
    </div>
  );
}

// The document as it is printed and as the PDF looks. Read-only.
export function PaperDocument({ d, className }: { readonly d: Doc; readonly className?: string }) {
  const w = useInvoiceWorld();
  const party = partyOf(w, d);
  const related = relatedText(w, d);
  return (
    <article className={cn('flex flex-col gap-6 rounded-2xl bg-white p-5 text-foreground shadow-sm ring-1 ring-border md:p-8', d.status === 'voided' && 'opacity-60', className)}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-display text-2xl font-bold tracking-tight uppercase">{KIND_NAME[d.kind]}</p>
          <p className="font-mono text-sm">№ {d.number}</p>
          {related !== null && <p className="text-sm text-muted-foreground">{related}</p>}
        </div>
        <div className="text-right text-sm">
          <p>Дата: {date(d.issueDate)}</p>
          {d.kind !== 'proforma' && <p>Данъчно събитие: {date(d.taxDate)}</p>}
          {d.status === 'draft' && <p className="font-semibold text-warning">ЧЕРНОВА</p>}
          {d.status === 'voided' && <p className="font-semibold text-destructive">АНУЛИРАНА</p>}
        </div>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <PartyBox title="Доставчик" p={supplierOf(d.companyId)} />
        {party === undefined ? <div className="rounded-xl border-2 border-dashed p-3 text-sm text-muted-foreground">Получател: не е избран</div> : <PartyBox title="Получател" p={party} />}
      </div>
      <div className="-mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 pr-2 font-medium">#</th>
              <th className="py-2 pr-2 font-medium">Описание</th>
              <th className="py-2 pr-2 text-right font-medium">Кол.</th>
              <th className="py-2 pr-2 font-medium">Мярка</th>
              <th className="py-2 pr-2 text-right font-medium">Цена</th>
              <th className="py-2 pr-2 font-medium">ДДС</th>
              <th className="py-2 text-right font-medium">Стойност</th>
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l, i) => (
              <tr key={l.id} className="border-b last:border-0">
                <td className="py-2 pr-2 text-muted-foreground">{i + 1}</td>
                <td className="py-2 pr-2">{l.description || <span className="text-muted-foreground">—</span>}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{qtyText(l.qty)}</td>
                <td className="py-2 pr-2">{unitShortName(l.unit)}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{l.priceCents === null ? '—' : money(l.priceCents, d.currency)}</td>
                <td className="py-2 pr-2">{treatmentById(l.treatment).short}</td>
                <td className="py-2 text-right tabular-nums">{money(lineNet(l), d.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between">
        <div className="flex flex-col gap-1 text-sm">
          <p>
            Плащане: {MEANS_NAME[d.means]}
            {d.dueDate !== undefined && d.kind !== 'credit' && <> до {date(d.dueDate)}</>}
          </p>
          {d.means === 'transfer' && <p className="text-muted-foreground">{OWN_IBAN}</p>}
          {d.orderRef !== undefined && d.orderRef !== '' && <p className="text-muted-foreground">Поръчка: {d.orderRef}</p>}
          {d.reason !== undefined && d.reason !== '' && <p className="text-muted-foreground">{d.status === 'voided' ? 'Причина за анулиране' : 'Основание'}: {d.reason}</p>}
          {d.note !== undefined && d.note !== '' && <p className="text-muted-foreground">{d.note}</p>}
        </div>
        <TotalsBlock d={d} className="sm:w-80" />
      </div>
    </article>
  );
}

function PartyBox({ title, p }: { readonly title: string; readonly p: Party }) {
  return (
    <div className="rounded-xl bg-secondary p-3 text-sm">
      <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">{title}</p>
      <p className="font-semibold">{p.name}</p>
      {partyLines(p).map((s) => (
        <p key={s} className="text-muted-foreground">
          {s}
        </p>
      ))}
    </div>
  );
}

// --- The e-invoice ----------------------------------------------------------------------------------------------

const TYPE_CODE = { invoice: '380', credit: '381', debit: '383', proforma: '325' } as const;
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const amt = (c: number): string => (c / 100).toFixed(2);

// The UBL 2.1 file of EN 16931 (simplified): what the sector „Е-фактури“ only sends.
export function ublOf(w: World, d: Doc): string {
  const p = partyOf(w, d);
  const t = totalsOf(d);
  const lines = d.lines
    .map((l, i) => {
      const tr = treatmentById(l.treatment);
      return `  <cac:${d.kind === 'credit' ? 'CreditNote' : 'Invoice'}Line>
    <cbc:ID>${String(i + 1)}</cbc:ID>
    <cbc:${d.kind === 'credit' ? 'Credited' : 'Invoiced'}Quantity unitCode="${l.unit}">${String(l.qty)}</cbc:${d.kind === 'credit' ? 'Credited' : 'Invoiced'}Quantity>
    <cbc:LineExtensionAmount currencyID="${d.currency}">${amt(lineNet(l))}</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>${esc(l.description)}</cbc:Name>
      <cac:ClassifiedTaxCategory><cbc:ID>${tr.category}</cbc:ID><cbc:Percent>${String(tr.rateBp / 100)}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="${d.currency}">${amt(l.priceCents ?? 0)}</cbc:PriceAmount></cac:Price>
  </cac:${d.kind === 'credit' ? 'CreditNote' : 'Invoice'}Line>`;
    })
    .join('\n');
  const subtotals = t.byRate
    .map(
      (r) => `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${d.currency}">${amt(r.base)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${d.currency}">${amt(r.vat)}</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>${r.treatment.category}</cbc:ID><cbc:Percent>${String(r.treatment.rateBp / 100)}</cbc:Percent>${r.treatment.basis === undefined ? '' : `<cbc:TaxExemptionReason>${esc(r.treatment.basis)}</cbc:TaxExemptionReason>`}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>`,
    )
    .join('\n');
  const root = d.kind === 'credit' ? 'CreditNote' : 'Invoice';
  const related = docById(w, d.relatedId);
  return `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017</cbc:CustomizationID>
  <cbc:ID>${d.number}</cbc:ID>
  <cbc:IssueDate>${d.issueDate}</cbc:IssueDate>
  ${d.dueDate === undefined ? '' : `<cbc:DueDate>${d.dueDate}</cbc:DueDate>\n  `}<cbc:${root}TypeCode>${TYPE_CODE[d.kind]}</cbc:${root}TypeCode>
  <cbc:TaxPointDate>${d.taxDate}</cbc:TaxPointDate>
  <cbc:DocumentCurrencyCode>${d.currency}</cbc:DocumentCurrencyCode>
  ${d.currency === 'EUR' ? '' : `<cbc:TaxCurrencyCode>EUR</cbc:TaxCurrencyCode>\n  `}${d.buyerRef === undefined || d.buyerRef === '' ? '' : `<cbc:BuyerReference>${esc(d.buyerRef)}</cbc:BuyerReference>\n  `}${d.orderRef === undefined || d.orderRef === '' ? '' : `<cac:OrderReference><cbc:ID>${esc(d.orderRef)}</cbc:ID></cac:OrderReference>\n  `}${related === undefined || related.kind === 'proforma' ? '' : `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${related.number}</cbc:ID><cbc:IssueDate>${related.issueDate}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>\n  `}<cac:AccountingSupplierParty><cac:Party><cac:PartyName><cbc:Name>${esc(supplierOf(d.companyId).name)}</cbc:Name></cac:PartyName><cac:PartyTaxScheme><cbc:CompanyID>${supplierOf(d.companyId).vat ?? supplierOf(d.companyId).eik ?? ''}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyName><cbc:Name>${esc(p?.name ?? '')}</cbc:Name></cac:PartyName><cac:PostalAddress><cbc:CityName>${esc(p?.city ?? '')}</cbc:CityName><cac:Country><cbc:IdentificationCode>${p?.country ?? ''}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>${p?.vat === undefined ? '' : `<cac:PartyTaxScheme><cbc:CompanyID>${p.vat}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`}</cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans><cbc:PaymentMeansCode>${MEANS_CODE[d.means]}</cbc:PaymentMeansCode>${d.means === 'transfer' ? `<cac:PayeeFinancialAccount><cbc:ID>${OWN_IBAN.split(' · ')[0]?.replace(/\s/g, '') ?? ''}</cbc:ID></cac:PayeeFinancialAccount>` : ''}</cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${d.currency}">${amt(t.vat)}</cbc:TaxAmount>
${subtotals}
  </cac:TaxTotal>${d.currency === 'EUR' || t.vatEur === null ? '' : `\n  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">${amt(t.vatEur)}</cbc:TaxAmount></cac:TaxTotal>`}
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${d.currency}">${amt(t.base)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${d.currency}">${amt(t.base)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${d.currency}">${amt(t.total)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${d.currency}">${amt(t.total)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${lines}
</${root}>
`;
}

export function downloadUbl(w: World, d: Doc): void {
  const blob = new Blob([ublOf(w, d)], { type: 'application/xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${d.kind === 'credit' ? 'credit-note' : 'invoice'}-${d.number}.xml`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function DownloadButtons({ d, size = 'sm' }: { readonly d: Doc; readonly size?: 'sm' | 'default' }) {
  const w = useInvoiceWorld();
  return (
    <>
      <Button variant="outline" size={size} onClick={() => toast.success(`PDF на ${docTitle(d)} е свален (в прототипа: нищо не се сваля).`)}>
        <Download /> PDF
      </Button>
      {d.kind !== 'proforma' && (
        <Button variant="outline" size={size} onClick={() => downloadUbl(w, d)}>
          <FileCode2 /> UBL
        </Button>
      )}
    </>
  );
}

// What the e-invoice carries beyond the printed page, by the business terms of EN 16931.
export function EInvoiceChecks({ d }: { readonly d: Doc }) {
  const w = useInvoiceWorld();
  const p = partyOf(w, d);
  const rows: { ok: boolean; text: string }[] = [
    { ok: true, text: `Вид на документа (BT-3): ${TYPE_CODE[d.kind]}` },
    { ok: d.lines.every((l) => l.unit !== undefined), text: 'Код на мярката на всеки ред (BT-130)' },
    { ok: true, text: 'Категория на ДДС на всеки ред (BT-151)' },
    { ok: true, text: 'Основание за неначисляване (BT-120), където няма ДДС' },
    { ok: p !== undefined && (p.kind === 'person' || p.kind === 'world' || p.vat !== undefined || p.eik !== undefined), text: 'Идентификатор на купувача (BT-47/48)' },
    { ok: true, text: `Начин на плащане (BT-81): ${MEANS_CODE[d.means]}` },
  ];
  if (d.kind === 'credit' || d.kind === 'debit') rows.push({ ok: d.relatedId !== undefined, text: 'Препратка към фактурата (BT-25)' });
  if (d.currency !== 'EUR') rows.push({ ok: totalsOf(d).vatEur !== null, text: 'ДДС в евро (BT-111)' });
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {rows.map((r) => (
        <li key={r.text} className="flex items-start gap-2">
          {r.ok ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <X className="mt-0.5 size-4 shrink-0 text-destructive" />}
          <span className={r.ok ? '' : 'text-destructive'}>{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

// --- The sections the variants share ----------------------------------------------------------------------------

export function CounterpartiesSection({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const w = useInvoiceWorld();
  const docs = docsOf(w, companyId);
  const list = counterpartiesOf(w, companyId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Контрагенти" description={`${companyName} · ${String(list.length)} контрагента · списъкът е само на тази фирма`} />
      <Card>
        <CardContent className="flex flex-col divide-y">
          {list.map((c) => {
            const owed = docs.filter((d) => d.counterpartyId === c.id && d.status === 'issued' && !d.paid && d.kind !== 'proforma').reduce((s, d) => s + signed(d, totalsOf(d).totalEur ?? 0), 0);
            return (
              <div key={c.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-sm text-muted-foreground">{partyLines(c).join(' · ')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant="outline">{PARTY_KIND_NAME[c.kind]}</Badge>
                  {c.checkedIn !== undefined && <Badge variant="secondary">проверен в {c.checkedIn}</Badge>}
                  {owed !== 0 && <span className="font-semibold tabular-nums">дължи {money(owed)}</span>}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">Нов контрагент се добавя от фактурата: по ЕИК от Търговския регистър, по ДДС номер от VIES, или на ръка.</p>
    </div>
  );
}

export function ProductsSection({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const w = useInvoiceWorld();
  const list = productsOf(w, companyId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Продукти и услуги" description={`${companyName} · име и мярка, за да се избират в нов ред. Цената и ставката са във фактурата.`} />
      <Card>
        <CardContent className="flex flex-col divide-y">
          {list.map((p) => (
            <div key={p.id} className={cn('flex items-center justify-between gap-3 py-3', !p.active && 'text-muted-foreground')}>
              <div className="min-w-0">
                <p className="font-semibold">{p.name}</p>
                <p className="text-sm text-muted-foreground">мярка: {UNITS.find((u) => u.code === p.unit)?.name}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => actions.setProductActive(p.id, !p.active)}>
                {p.active ? 'Спри' : 'Пусни отново'}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">Ред, написан на ръка, става продукт, когато фактурата се издаде, освен ако не е отказано за този ред. Използван продукт се спира, не се трие.</p>
    </div>
  );
}

export function NumberingSection({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const w = useInvoiceWorld();
  const gaps = gapsOf(w, companyId);
  const start = w.starts[companyId];
  const hasDocs = docsOf(w, companyId).some((d) => d.kind !== 'proforma');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Номерация" description={`${companyName} · десет цифри, без нулиране в нова година`} />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Фактури и известия</CardTitle>
            <CardDescription>Една обща поредица. Следващ номер: {nextNumber(w, companyId, 'invoice')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>Първи номер в Invoicely: {start?.invoice ?? '0000000001'}</p>
            {!hasDocs && <p className="text-muted-foreground">Ако фирмата е издавала в друга програма, първата фактура тук продължава оттам.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Проформи</CardTitle>
            <CardDescription>Своя поредица: проформата не е данъчен документ. Следващ номер: {nextNumber(w, companyId, 'proforma')}</CardDescription>
          </CardHeader>
        </Card>
      </div>
      <GapsCard companyId={companyId} gaps={gaps} />
    </div>
  );
}

// A gap is a warning, not an error, filled by hand with a voided number (ADR-0001).
export function GapsCard({ companyId, gaps, compact = false }: { readonly companyId: string; readonly gaps: readonly string[]; readonly compact?: boolean }) {
  if (gaps.length === 0) return null;
  return (
    <Card variant="warning" className={compact ? 'py-4' : ''}>
      <CardContent className="flex flex-col gap-2">
        <p className="font-semibold text-warning">{gaps.length === 1 ? 'Пропуск в номерацията' : `${String(gaps.length)} пропуска в номерацията`}</p>
        {gaps.map((g) => (
          <div key={g} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              Номер <span className="font-mono">{g}</span> не е на никой документ.
            </span>
            <Button size="sm" variant="outline" onClick={() => actions.voidNumber(companyId, g)}>
              Анулирай номера
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// The reason asked before a document is voided, inline where the button was.
export function VoidForm({ d, onDone }: { readonly d: Doc; readonly onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-destructive-soft p-3">
      <p className="text-sm font-semibold text-destructive">Анулиране на {docTitle(d)}</p>
      <p className="text-xs text-muted-foreground">Номерът остава зает завинаги. Документът остава видим.</p>
      <Input autoFocus placeholder="Причина" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="destructive"
          disabled={reason.trim() === ''}
          onClick={() => {
            actions.voidDoc(d.id, reason.trim());
            onDone();
          }}
        >
          Анулирай
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Отказ
        </Button>
      </div>
    </div>
  );
}

export function Empty({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <Card variant="dashed">
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <p className="font-display text-xl font-bold">{title}</p>
        {children}
      </CardContent>
    </Card>
  );
}
