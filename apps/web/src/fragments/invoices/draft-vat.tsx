import { useState } from 'react';
import { CheckIcon, PencilLine, SearchIcon, XIcon } from 'lucide-react';
import { FREE_LEGAL_BASIS_MAX_LENGTH } from '@invoicely/shared';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { SectionLabel } from '../../components/section-label';
import { Segmented } from '../../components/segmented';
import { Textarea } from '../../components/textarea';
import { cn } from '../../components/utils';
import { t } from '../../i18n/t';
import type { VatTreatment } from '../../services/vat-treatments';
import {
  BASIS_KINDS,
  casesMatching,
  lineVatOf,
  linesVatOf,
  linesWithBasis,
  linesWithVat,
  vatChoicesOf,
  type BasisKind,
  type DraftLineValues,
  type VatChoices,
} from './invoice-values';
import type { Draft } from './use-draft';

// The VAT of a draft, under „Данъчна основа“ (spec „Черновата с „От / До“…“, INV-297, by the approved prototype
// prototype/chernova-dds): „Начислява се ДДС“ with 20 % or 9 % for all the lines; „ДДС на всеки ред“ with 20 %, 9 % or
// 0 % on each line; and „Основание за неначисляване на ДДС“, one for every line without VAT, chosen from the list of
// the law grouped by kind, with a search, or written freely after its kind is chosen. The lines carry the treatments;
// the api says what remains.

/** What the line shows in „ДДС на всеки ред“: the id of its rate, „0“ for a line without VAT, empty for neither. */
const ZERO = '0';

export interface DraftVat {
  readonly choices: VatChoices;
  /** „Начислява се ДДС“. */
  readonly charge: boolean;
  /** „ДДС на всеки ред“. */
  readonly perLine: boolean;
  /** The rate of every line, when one rate is for all of them. */
  readonly rateId: string | null;
  /** The basis of the lines without VAT: the one they carry, or the one chosen last. */
  readonly basis: VatTreatment | null;
  /** The list of the bases is open. */
  readonly picking: boolean;
  /** The basis is shown: a line is without VAT, or is about to be. */
  readonly needsBasis: boolean;
  /** No VAT is wanted for the document or a line, and no basis is chosen yet: „Остава“ says so. */
  readonly pending: boolean;
  readonly lineChoice: (line: DraftLineValues) => string;
  readonly setCharge: (on: boolean) => void;
  readonly setRate: (id: string) => void;
  readonly setPerLine: (on: boolean) => void;
  readonly setLineVat: (key: string, value: string) => void;
  readonly pickBasis: (id: string) => void;
  readonly setPicking: (open: boolean) => void;
  /** A new counterparty: the api moves the lines, what waited for a basis is over. */
  readonly reset: () => void;
}

/** The VAT of the draft: read from its lines, and what the person has chosen that the lines cannot say yet. */
export function useDraftVat(draft: Draft, all: readonly VatTreatment[], offered: readonly VatTreatment[], startsWith: VatTreatment | undefined): DraftVat {
  const { lines } = draft.values;
  const choices = vatChoicesOf(offered);
  const now = linesVatOf(lines, all);
  // „Начислява се ДДС“ cleared before a basis is chosen; the lines marked 0 % before it.
  const [noVat, setNoVat] = useState(false);
  const [pendingZero, setPendingZero] = useState<ReadonlySet<string>>(new Set());
  // „ДДС на всеки ред“ as ticked; null: as the lines are.
  const [perLineWanted, setPerLineWanted] = useState<boolean | null>(null);
  const [lastBasisId, setLastBasisId] = useState<string | null>(null);
  const [lastRateId, setLastRateId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const charge = !noVat && (lines.length === 0 ? lineVatOf(startsWith) === 'rate' : now.charge);
  const perLine = charge && (perLineWanted ?? now.perLine);
  const offeredBasis = (id: string | null): VatTreatment | undefined => (id === null ? undefined : offered.find((one) => one.id === id && one.basisKind !== null));
  const basis = all.find((one) => one.id === now.basisId) ?? offeredBasis(lastBasisId) ?? null;
  const zeroLines = lines.filter((line) => pendingZero.has(line.key) || lineVatOf(all.find((one) => one.id === line.vatTreatmentId)) === 'basis');
  const pending = noVat || lines.some((line) => pendingZero.has(line.key));
  const rateOf = (): string | undefined => now.rateId ?? offered.find((one) => one.id === lastRateId)?.id ?? choices.rates[0]?.id;

  return {
    choices,
    charge,
    perLine,
    rateId: perLine ? null : now.rateId,
    basis,
    picking: picking || (pending && basis === null),
    needsBasis: choices.registered && (!charge || zeroLines.length > 0),
    pending,
    lineChoice: (line) => {
      if (pendingZero.has(line.key)) return ZERO;
      const kind = lineVatOf(all.find((one) => one.id === line.vatTreatmentId));
      return kind === 'rate' ? line.vatTreatmentId : kind === 'basis' ? ZERO : '';
    },
    setCharge: (on) => {
      setPendingZero(new Set());
      if (on) {
        setNoVat(false);
        setPerLineWanted(false);
        const rate = rateOf();
        if (rate !== undefined) draft.setLines(linesWithVat(lines, rate));
        return;
      }
      setPerLineWanted(false);
      const known = basis === null ? undefined : offeredBasis(basis.id);
      if (known === undefined) {
        setNoVat(true);
        setPicking(true);
      } else draft.setLines(linesWithVat(lines, known.id));
    },
    setRate: (id) => {
      setLastRateId(id);
      draft.setLines(linesWithVat(lines, id));
    },
    setPerLine: (on) => {
      setPerLineWanted(on);
      if (on) return;
      setPendingZero(new Set());
      const rate = rateOf();
      if (rate !== undefined) draft.setLines(linesWithVat(lines, rate));
    },
    setLineVat: (key, value) => {
      const others = new Set([...pendingZero].filter((one) => one !== key));
      if (value !== ZERO) {
        setLastRateId(value);
        setPendingZero(others);
        draft.setLines(lines.map((line) => (line.key === key ? { ...line, vatTreatmentId: value } : line)));
        return;
      }
      const known = basis === null ? undefined : offeredBasis(basis.id);
      if (known !== undefined) {
        setPendingZero(others);
        draft.setLines(lines.map((line) => (line.key === key ? { ...line, vatTreatmentId: known.id } : line)));
      } else {
        setPendingZero(new Set([...others, key]));
        setPicking(true);
      }
    },
    pickBasis: (id) => {
      const also = noVat ? new Set(lines.map((line) => line.key)) : pendingZero;
      setLastBasisId(id);
      setNoVat(false);
      setPendingZero(new Set());
      setPicking(false);
      draft.setLines(linesWithBasis(lines, all, id, also));
    },
    setPicking,
    reset: () => {
      setNoVat(false);
      setPendingZero(new Set());
      setPerLineWanted(null);
      setPicking(false);
    },
  };
}

/** „20 %“ of a rate of 2000 basis points. */
export function rateLabel(rateBp: number | null): string {
  return `${String((rateBp ?? 0) / 100)} %`;
}

/** „ДДС на всеки ред“ beside the value of a line: its 20 %, 9 % or 0 %. */
export function LineVatChoice({ vat, line, n }: { readonly vat: DraftVat; readonly line: DraftLineValues; readonly n: number }) {
  const options = [...vat.choices.rates.map((rate) => ({ value: rate.id, label: rateLabel(rate.vatRateBp) })), { value: ZERO, label: t('invoices.line.zero') }];
  return <Segmented label={t('invoices.line.vatOf', { n })} options={options} value={vat.lineChoice(line)} onValueChange={(value) => vat.setLineVat(line.key, value)} />;
}

interface VatBlockProps {
  readonly vat: DraftVat;
  readonly freeLegalBasis: string;
  readonly onFreeLegalBasis: (text: string) => void;
  /** What the api says of the basis: two bases on one document, a free basis without its text. */
  readonly problem: string | undefined;
}

/** The ticks, the rate of all the lines and the basis, between „Данъчна основа“ and the rows of the sums. */
export function VatBlock({ vat, freeLegalBasis, onFreeLegalBasis, problem }: VatBlockProps) {
  const { choices } = vat;
  let hint: string;
  if (!vat.charge) hint = t('invoices.vat.hintNone');
  else if (vat.perLine) hint = t('invoices.vat.hintPerLine');
  else hint = t('invoices.vat.hintAll', { rate: rateLabel(choices.rates.find((rate) => rate.id === vat.rateId)?.vatRateBp ?? choices.rates[0]?.vatRateBp ?? null) });
  return (
    <div className="flex flex-col gap-2 border-y py-3 text-sm">
      <SectionLabel>{t('invoices.vat.heading')}</SectionLabel>
      {choices.registered ? (
        <>
          <Checkbox className="text-sm" label={t('invoices.vat.charge')} checked={vat.charge} onChange={(event) => vat.setCharge(event.target.checked)} />
          {vat.charge && !vat.perLine && choices.rates.length > 1 && (
            <Segmented
              label={t('invoices.vat.rate')}
              options={choices.rates.map((rate) => ({ value: rate.id, label: rateLabel(rate.vatRateBp) }))}
              value={vat.rateId ?? ''}
              onValueChange={vat.setRate}
            />
          )}
          <Checkbox className="text-sm" label={t('invoices.vat.perLine')} checked={vat.perLine} disabled={!vat.charge} onChange={(event) => vat.setPerLine(event.target.checked)} />
          <p className="text-xs text-muted-foreground wrap-break-word">{hint}</p>
          {vat.needsBasis && <BasisPicker vat={vat} freeLegalBasis={freeLegalBasis} onFreeLegalBasis={onFreeLegalBasis} />}
          {problem !== undefined && <p className="text-xs text-warning wrap-break-word">{problem}</p>}
        </>
      ) : (
        <p className="text-xs text-muted-foreground wrap-break-word">{t('invoices.vat.notRegistered')}</p>
      )}
    </div>
  );
}

function CaseRow({ treatment, chosen, onPick }: { readonly treatment: VatTreatment; readonly chosen: boolean; readonly onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onPick}
      className={cn('flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', chosen && 'bg-secondary')}
    >
      <CheckIcon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', !chosen && 'invisible')} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium wrap-break-word">{treatment.title}</span>
        <span className="block text-xs text-muted-foreground wrap-break-word">{treatment.legalBasis}</span>
      </span>
    </button>
  );
}

// „Основание за неначисляване на ДДС“: what is chosen, with „Смени“; it opens the list, grouped by kind, with a search,
// and „Друго основание…“ at its end. Only the cases this counterparty may carry: the api offers them.
function BasisPicker({ vat, freeLegalBasis, onFreeLegalBasis }: Omit<VatBlockProps, 'problem'>) {
  const [query, setQuery] = useState('');
  const { basis, choices } = vat;
  const found = casesMatching(choices.cases, query);
  const groups = BASIS_KINDS.map((kind) => ({ kind, items: found.filter((one) => one.basisKind === kind) })).filter((group) => group.items.length > 0);
  const typed = query.trim();
  const free = choices.free.find((one) => one.basisKind === 'exempt') ?? choices.free[0];
  function pick(id: string, text?: string): void {
    vat.pickBasis(id);
    if (text !== undefined && text !== '') onFreeLegalBasis(text);
    setQuery('');
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{t('invoices.basis.label')}</p>
      {basis !== null && !vat.picking && (
        <div className="flex items-start justify-between gap-2 rounded-xl border bg-card p-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium wrap-break-word">
              {basis.freeBasis && basis.basisKind !== null ? t('invoices.basis.free', { kind: t(`invoices.basis.kindShort.${basis.basisKind}`) }) : basis.title}
            </p>
            <p className="text-xs text-muted-foreground wrap-break-word">{basis.freeBasis ? freeLegalBasis.trim() || t('invoices.basis.write') : basis.legalBasis}</p>
          </div>
          <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={() => vat.setPicking(true)}>
            {t('invoices.basis.change')}
          </Button>
        </div>
      )}
      {vat.picking && (
        <div className="flex flex-col gap-1 rounded-2xl border bg-popover p-2 shadow-sm">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <SearchIcon aria-hidden="true" className="absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input type="search" aria-label={t('invoices.basis.search')} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('invoices.basis.search')} className="pl-9" />
            </div>
            {basis !== null && (
              <button type="button" aria-label={t('invoices.basis.close')} className="rounded-full p-2 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring" onClick={() => vat.setPicking(false)}>
                <XIcon aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
          <div className="max-h-96 min-h-0 overflow-y-auto">
            {groups.map((group) => (
              <div key={group.kind} className="pt-2">
                <SectionLabel className="px-2 pb-1">{t(`invoices.basis.kind.${group.kind}`)}</SectionLabel>
                {group.items.map((one) => (
                  <CaseRow key={one.id} treatment={one} chosen={basis?.id === one.id} onPick={() => pick(one.id)} />
                ))}
              </div>
            ))}
            {found.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground wrap-break-word">{t('invoices.basis.nothing', { query: typed })}</p>}
            {free !== undefined && (
              <button
                type="button"
                onClick={() => pick(basis?.freeBasis === true ? basis.id : free.id, typed)}
                className="mt-2 flex w-full items-center gap-2 rounded-xl border-t px-2 py-3 text-left text-sm font-medium outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
              >
                <PencilLine aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 wrap-break-word">{typed === '' ? t('invoices.basis.other') : t('invoices.basis.otherWith', { query: typed })}</span>
              </button>
            )}
          </div>
        </div>
      )}
      {basis?.freeBasis === true && !vat.picking && <FreeBasis vat={vat} kind={basis.basisKind} freeLegalBasis={freeLegalBasis} onFreeLegalBasis={onFreeLegalBasis} />}
    </div>
  );
}

// The free basis: first its kind (it decides the cell of the declaration), then the text that goes on the document.
function FreeBasis({ vat, kind, freeLegalBasis, onFreeLegalBasis }: Omit<VatBlockProps, 'problem'> & { readonly kind: BasisKind | null }) {
  const kinds = vat.choices.free.flatMap((one) => (one.basisKind === null ? [] : [{ value: one.id, kind: one.basisKind }]));
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-3">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">{t('invoices.basis.kindQuestion')}</p>
        <p className="text-xs text-muted-foreground">{t('invoices.basis.kindHint')}</p>
        <div role="group" aria-label={t('invoices.basis.kindQuestion')} className="flex flex-wrap gap-1.5">
          {kinds.map((one) => (
            <button
              key={one.value}
              type="button"
              aria-pressed={one.kind === kind}
              onClick={() => vat.pickBasis(one.value)}
              className={cn(
                'rounded-full border px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                one.kind === kind ? 'border-foreground bg-foreground text-background' : 'hover:bg-secondary',
              )}
            >
              {t(`invoices.basis.kindShort.${one.kind}`)}
            </button>
          ))}
        </div>
        {kind !== null && <p className="text-xs text-muted-foreground wrap-break-word">{t(`invoices.basis.kindNote.${kind}`)}</p>}
      </div>
      <FormField name="freeLegalBasis" label={t('invoices.basis.text')} hint={t('invoices.basis.textHint')}>
        <Textarea rows={2} maxLength={FREE_LEGAL_BASIS_MAX_LENGTH} value={freeLegalBasis} onChange={(event) => onFreeLegalBasis(event.target.value)} placeholder={t('invoices.basis.placeholder')} />
      </FormField>
    </div>
  );
}
