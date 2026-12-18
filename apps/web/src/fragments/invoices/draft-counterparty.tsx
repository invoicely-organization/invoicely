import { useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { counterpartyExistsDetailsSchema, isValidEik } from '@invoicely/shared';
import { Button } from '../../components/button';
import { Combobox } from '../../components/combobox';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { SectionLabel } from '../../components/section-label';
import { ApiError } from '../../helpers/api-error';
import { NON_EU_COUNTRIES, countryName } from '../../helpers/countries';
import { useDebounced } from '../../helpers/use-debounced';
import { t } from '../../i18n/t';
import { addressPartsOf, findEik, findVatNumber, foreignAddressPartsOf, viesCompanyOf } from '../../services/companies';
import { counterpartyKeys, searchCounterparties, type Counterparty, type CounterpartyType } from '../../services/counterparties';
import { checkCounterpartyVies, createCounterparty } from '../../services/generated';
import type { CreateCounterpartyBody } from '../../services/generated/model';
import { queryClient } from '../../services/query-client';
import type { SalesDocument } from '../../services/sales-documents';

// Who a draft is for, in its panel (the approved prototype, variant 3): the chosen counterparty as a card with its
// name, address, ЕИК and VAT number, changed with a click; else the search of the saved counterparties by name, ЕИК
// or VAT number. A whole ЕИК and a VAT number of another member state that no saved counterparty has are asked from
// VIES (GET /registry/eik/{eik}, GET /registry/vat/{vatNumber}): the company VIES knows is added and chosen with one
// click, and the answer of VIES is kept as evidence on its card. VIES knows only companies registered for VAT; any
// other company, a company outside the EU and a person are added by hand here, with what an invoice asks of its
// recipient: the name, the address and the town.

// How long after the last key the search is asked.
const SEARCH_AFTER_MS = 300;
// A VAT number of another member state as it is typed: two letters that are not BG, then 2 to 12 letters or digits,
// one of them a digit (so a name is not asked from VIES).
const FOREIGN_VAT_NUMBER = /^(?!BG)[A-Z]{2}(?=[A-Z0-9]*\d)[A-Z0-9]{2,12}$/;

// The ЕИК a search text is when it is a whole one with the right check digit: 9 or 13 digits, with or without „BG“
// before them (a Bulgarian VAT number); null for any other text.
function wholeEikOf(text: string): string | null {
  const eik = text.replace(/^bg/i, '');
  return isValidEik(eik) ? eik : null;
}

/** A counterparty to add by hand: what is known of it and what is asked. */
interface ByHand {
  readonly type: CounterpartyType;
  readonly name: string;
  readonly street: string;
  readonly city: string;
  /** Known and not asked: the ЕИК of a Bulgarian company, the VAT number and the country of one of the EU. */
  readonly known: { readonly [field in 'eik' | 'vatNumber' | 'country' | 'postalCode' | 'streetNumber']?: string | null | undefined };
}

/** A company VIES knows, as the card „Намерена във VIES“ shows it and as it is added. */
interface FromVies {
  readonly name: string;
  readonly identifier: string;
  readonly address: string | null;
  readonly body: CreateCounterpartyBody;
}

// The company of a search text in VIES: by a whole ЕИК, or by a VAT number of another member state. `missingEik` is the
// ЕИК VIES has no company for: it is added by hand.
async function lookUp(text: string, signal: AbortSignal): Promise<{ readonly found: FromVies | null; readonly missingEik: string | null }> {
  const eik = wholeEikOf(text);
  if (eik !== null) {
    const answer = await findEik(eik, signal);
    const company = answer === null ? null : viesCompanyOf(answer);
    if (answer === null || company === null) return { found: null, missingEik: answer === null ? null : eik };
    const parts = company.address === null ? null : addressPartsOf(company.address);
    return {
      missingEik: null,
      found: {
        name: company.name,
        identifier: answer.vatNumber ?? eik,
        address: company.address,
        body: {
          type: 'bg_company',
          name: company.name,
          eik,
          ...(answer.vatNumber === null ? {} : { vatNumber: answer.vatNumber }),
          ...(parts === null ? {} : { street: parts.street, streetNumber: parts.streetNumber, city: parts.city, postalCode: parts.postalCode }),
        },
      },
    };
  }
  const company = await findVatNumber(text, signal);
  if (company === null) return { found: null, missingEik: null };
  const parts = foreignAddressPartsOf(company.address);
  return {
    missingEik: null,
    found: {
      name: company.name,
      identifier: company.vatNumber,
      address: company.address,
      body: { type: 'eu_company', name: company.name, vatNumber: company.vatNumber, country: company.country, ...(parts ?? {}) },
    },
  };
}

interface DraftCounterpartyProps {
  readonly companyId: string;
  /** The counterparty of the draft as the api keeps it. */
  readonly counterpartyId: string | null;
  readonly party: SalesDocument['counterparty'];
  readonly onChoose: (counterpartyId: string) => void;
  /** A note is to the counterparty of its invoice: the card is not changed. */
  readonly fixed?: boolean;
}

export function DraftCounterparty({ companyId, counterpartyId, party, onChoose, fixed = false }: DraftCounterpartyProps) {
  // The card is replaced by the search at a click on it; a draft without a counterparty starts with the search.
  const [picking, setPicking] = useState(false);
  // The name of the one just chosen, until the api answers with its card.
  const [chosenName, setChosenName] = useState<string | null>(null);

  function choose(id: string, name: string): void {
    setChosenName(name);
    setPicking(false);
    onChoose(id);
  }

  if (counterpartyId !== null && !picking) {
    const name = party?.name ?? chosenName ?? '';
    const numbers = [
      party?.eik == null ? null : t('invoices.party.eik', { eik: party.eik }),
      party?.vatNumber == null ? null : t('invoices.party.vat', { vatNumber: party.vatNumber }),
    ].filter((part) => part !== null);
    if (fixed) {
      return (
        <div className="rounded-xl bg-secondary p-3 text-sm">
          <SectionLabel>{t('invoices.party.to')}</SectionLabel>
          <p className="font-semibold wrap-break-word">{name}</p>
          {party?.address != null && <p className="text-muted-foreground wrap-break-word">{party.address}</p>}
          {numbers.length > 0 && <p className="text-muted-foreground wrap-break-word">{numbers.join(t('sales.panel.separator'))}</p>}
          <p className="mt-1 text-xs text-muted-foreground">{t('invoices.counterparty.ofInvoice')}</p>
        </div>
      );
    }
    return (
      <button
        type="button"
        aria-label={t('invoices.counterparty.change', { name })}
        className="flex w-full items-start justify-between gap-3 rounded-xl bg-secondary p-3 text-left text-sm outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setPicking(true)}
      >
        <span className="min-w-0">
          <SectionLabel asChild>
            <span className="block">{t('invoices.party.to')}</span>
          </SectionLabel>
          <span className="block font-semibold wrap-break-word">{name}</span>
          {party?.address != null && <span className="block text-muted-foreground wrap-break-word">{party.address}</span>}
          {numbers.length > 0 && <span className="block text-muted-foreground wrap-break-word">{numbers.join(t('sales.panel.separator'))}</span>}
        </span>
        <span className="shrink-0 font-medium underline decoration-border decoration-2 underline-offset-4">{t('invoices.change')}</span>
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <SectionLabel>{t('invoices.party.to')}</SectionLabel>
      <Picker companyId={companyId} autoFocus={picking} onChoose={choose} onCancel={counterpartyId === null ? null : () => setPicking(false)} />
    </div>
  );
}

interface PickerProps {
  readonly companyId: string;
  readonly autoFocus: boolean;
  readonly onChoose: (id: string, name: string) => void;
  /** Back to the card of the counterparty the draft has; null when it has none. */
  readonly onCancel: (() => void) | null;
}

function Picker({ companyId, autoFocus, onChoose, onCancel }: PickerProps) {
  const [text, setText] = useState('');
  const [byHand, setByHand] = useState<ByHand | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One Idempotency-Key for one counterparty to add: a second click or a retry adds no second one.
  const keys = useRef(new Map<string, string>());
  const q = useDebounced(text.trim(), SEARCH_AFTER_MS);

  const saved = useQuery({
    queryKey: [...counterpartyKeys.lists(companyId), 'choice', q],
    queryFn: ({ signal }) => searchCounterparties(companyId, q, signal),
    placeholderData: keepPreviousData,
  });
  // Asked from VIES only when no saved counterparty answers the text.
  const asked = q.replace(/\s+/g, '').toUpperCase();
  const askVies = saved.data?.length === 0 && !saved.isPlaceholderData && (wholeEikOf(asked) !== null || FOREIGN_VAT_NUMBER.test(asked));
  const vies = useQuery({ queryKey: ['registry', 'choice', asked], queryFn: ({ signal }) => lookUp(asked, signal), enabled: askVies, staleTime: 60_000, retry: false });
  const found = askVies ? (vies.data?.found ?? null) : null;
  const missingEik = askVies ? (vies.data?.missingEik ?? null) : null;

  // Adds the counterparty and chooses it; one that exists already is chosen as it is.
  async function add(body: CreateCounterpartyBody, fromVies: boolean): Promise<void> {
    const intent = JSON.stringify(body);
    const key = keys.current.get(intent) ?? crypto.randomUUID();
    keys.current.set(intent, key);
    setAdding(true);
    setError(null);
    try {
      const created: Counterparty = await createCounterparty(companyId, body, { 'Idempotency-Key': key });
      queryClient.setQueryData(counterpartyKeys.one(companyId, created.id), created);
      void queryClient.invalidateQueries({ queryKey: counterpartyKeys.lists(companyId) });
      // What VIES said of the VAT number is kept as evidence on the card of the counterparty; a VIES that does not
      // answer now stops nothing.
      if (fromVies && created.vatNumber !== null) {
        void checkCounterpartyVies(companyId, created.id, { 'Idempotency-Key': crypto.randomUUID() }).catch(() => undefined);
      }
      onChoose(created.id, created.name);
    } catch (failure) {
      const exists = failure instanceof ApiError && failure.code === 'COUNTERPARTY_EXISTS' ? counterpartyExistsDetailsSchema.safeParse(failure.details) : null;
      if (exists?.success === true) onChoose(exists.data.existingId, body.name);
      else setError(failure instanceof ApiError ? (failure.fields[0]?.message ?? failure.message) : t('counterparties.saveFailed'));
    } finally {
      setAdding(false);
    }
  }

  // „Добави и избери“: at once when VIES gave the street and the town an invoice asks for; else they are asked first.
  function addFound(company: FromVies): void {
    const { body } = company;
    if ((body.street ?? '') !== '' && (body.city ?? '') !== '') void add(body, true);
    else {
      setError(null);
      setByHand({
        type: body.type ?? 'bg_company',
        name: body.name,
        street: body.street ?? '',
        city: body.city ?? '',
        known: { eik: body.eik, vatNumber: body.vatNumber, country: body.country, postalCode: body.postalCode, streetNumber: body.streetNumber },
      });
    }
  }

  if (byHand !== null) {
    return (
      <ByHandForm
        start={byHand}
        adding={adding}
        error={error}
        onAdd={(body) => void add(body, byHand.known.vatNumber != null)}
        onCancel={() => {
          setError(null);
          setByHand(null);
        }}
      />
    );
  }

  const empty: ByHand = { type: 'non_eu_company', name: '', street: '', city: '', known: {} };
  return (
    <div className="flex flex-col gap-2">
      <FormField name="draft-counterparty" label={t('invoices.field.counterparty')} error={error ?? undefined}>
        <Input
          type="search"
          autoComplete="off"
          autoFocus={autoFocus}
          value={text}
          placeholder={t('invoices.counterparty.placeholder')}
          onChange={(event) => setText(event.target.value)}
        />
      </FormField>
      {saved.data !== undefined && saved.data.length > 0 && (
        <ul aria-label={t('invoices.counterparty.saved')} className="flex max-h-64 flex-col overflow-y-auto rounded-xl bg-secondary p-1 text-sm">
          {saved.data.map((counterparty) => (
            <li key={counterparty.id}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-3 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onChoose(counterparty.id, counterparty.name)}
              >
                <span className="min-w-0 font-medium wrap-break-word">{counterparty.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {counterparty.vatNumber ?? counterparty.eik ?? t(`counterparties.typeInLine.${counterparty.type}`)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {saved.isError && <p role="alert" className="text-sm text-destructive">{t('invoices.counterparty.searchFailed')}</p>}
      {saved.data?.length === 0 && !saved.isPlaceholderData && q !== '' && !askVies && (
        <p className="text-sm text-muted-foreground">{t('counterparties.noneFound', { query: q })}</p>
      )}
      {askVies && vies.isFetching && <p className="text-sm text-muted-foreground">{t('counterparties.checking')}</p>}
      {askVies && !vies.isFetching && found === null && (
        <p className="text-sm text-muted-foreground">{t('invoices.counterparty.notInVies', { query: q })}</p>
      )}
      {found !== null && (
        <div className="flex flex-col gap-2 rounded-xl bg-secondary p-3 text-sm">
          <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">{t('invoices.counterparty.fromVies')}</p>
          <div className="min-w-0">
            <p className="font-semibold wrap-break-word">{found.name}</p>
            <p className="text-muted-foreground wrap-break-word">{[found.address, found.identifier].filter((part) => part !== null).join(t('sales.panel.separator'))}</p>
          </div>
          <Button type="button" size="sm" className="self-start" disabled={adding} aria-busy={adding} onClick={() => addFound(found)}>
            {t('invoices.counterparty.addAndChoose')}
          </Button>
        </div>
      )}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {missingEik !== null && (
          <Button type="button" variant="link" size="inline" onClick={() => setByHand({ ...empty, type: 'bg_company', known: { eik: missingEik } })}>
            {t('invoices.counterparty.bgByHand', { eik: missingEik })}
          </Button>
        )}
        <Button type="button" variant="link" size="inline" onClick={() => setByHand(empty)}>
          {t('counterparties.typeName.non_eu_company')}
        </Button>
        <Button type="button" variant="link" size="inline" onClick={() => setByHand({ ...empty, type: 'person' })}>
          {t('counterparties.typeName.person')}
        </Button>
        {onCancel !== null && (
          <Button type="button" variant="link" size="inline" onClick={onCancel}>
            {t('form.confirmCancel')}
          </Button>
        )}
      </p>
    </div>
  );
}

interface ByHandFormProps {
  readonly start: ByHand;
  readonly adding: boolean;
  readonly error: string | null;
  readonly onAdd: (body: CreateCounterpartyBody) => void;
  readonly onCancel: () => void;
}

// A counterparty added by hand, in the place of the search: its name, its country when it is a company outside the
// EU, the address and the town. The rest of its card is in „Контрагенти“.
function ByHandForm({ start, adding, error, onAdd, onCancel }: ByHandFormProps) {
  const [name, setName] = useState(start.name);
  const [country, setCountry] = useState('');
  const [street, setStreet] = useState(start.street);
  const [city, setCity] = useState(start.city);
  const outsideEu = start.type === 'non_eu_company';
  const chosen = NON_EU_COUNTRIES.find((c) => c.code === country);
  const ready = name.trim() !== '' && street.trim() !== '' && city.trim() !== '' && (!outsideEu || chosen !== undefined);
  const known = [
    start.known.eik == null ? null : t('invoices.party.eik', { eik: start.known.eik }),
    start.known.vatNumber == null ? null : t('invoices.party.vat', { vatNumber: start.known.vatNumber }),
    start.known.country == null ? null : countryName(start.known.country),
  ].filter((part) => part !== null);

  function searchCountries(query: string) {
    const typed = query.toLocaleLowerCase('bg');
    return Promise.resolve(NON_EU_COUNTRIES.filter((c) => c.name.toLocaleLowerCase('bg').includes(typed)).map((c) => ({ value: c.code, label: c.name })));
  }

  function submit(): void {
    if (!ready) return;
    const body: CreateCounterpartyBody = { type: start.type, name: name.trim(), street: street.trim(), city: city.trim() };
    // The street of VIES came with its number and its postal code; a street typed again is the whole address.
    const { eik, vatNumber, country: knownCountry, postalCode, streetNumber } = start.known;
    if (eik != null) body.eik = eik;
    if (vatNumber != null) body.vatNumber = vatNumber;
    if (outsideEu) body.country = country;
    else if (knownCountry != null) body.country = knownCountry;
    if (postalCode != null && postalCode !== '') body.postalCode = postalCode;
    if (streetNumber != null && streetNumber !== '' && street.trim() === start.street) body.streetNumber = streetNumber;
    onAdd(body);
  }

  return (
    <form
      aria-label={t(`counterparties.typeName.${start.type}`)}
      className="flex flex-col gap-3 rounded-xl bg-secondary p-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div>
        <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">{t(`counterparties.typeName.${start.type}`)}</p>
        {known.length > 0 && <p className="text-sm text-muted-foreground wrap-break-word">{known.join(t('sales.panel.separator'))}</p>}
      </div>
      <FormField name="draft-counterparty-name" label={t('counterparties.field.name')}>
        <Input type="text" autoComplete="off" autoFocus={start.name === ''} value={name} onChange={(event) => setName(event.target.value)} />
      </FormField>
      {outsideEu && (
        <FormField name="draft-counterparty-country" label={t('counterparties.field.country')}>
          <Combobox value={chosen === undefined ? null : { value: chosen.code, label: chosen.name }} onChange={(option) => setCountry(option?.value ?? '')} search={searchCountries} />
        </FormField>
      )}
      <FormField name="draft-counterparty-street" label={t('counterparties.address')}>
        <Input type="text" autoComplete="off" value={street} onChange={(event) => setStreet(event.target.value)} />
      </FormField>
      <FormField name="draft-counterparty-city" label={t('counterparties.field.city')}>
        <Input type="text" autoComplete="off" autoFocus={start.name !== ''} value={city} onChange={(event) => setCity(event.target.value)} />
      </FormField>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!ready || adding} aria-busy={adding}>
          {t('invoices.counterparty.addAndChoose')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {t('form.confirmCancel')}
        </Button>
      </div>
    </form>
  );
}
