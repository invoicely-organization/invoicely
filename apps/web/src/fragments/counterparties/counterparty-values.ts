import { COUNTERPARTY_ID_FIELDS, createCounterpartySchema, fieldErrorsOf, type FieldError } from '@invoicely/shared';
import type { CreateCounterpartyBody } from '../../services/generated/model';
import type { Counterparty, CounterpartyChanges, CounterpartyType } from '../../services/counterparties';
import { todaySofia } from '../../helpers/date';

// What the forms of a counterparty hold („Нов контрагент“ and the card, INV-223): every field as the text typed in it,
// the accounts as kept (without spaces, in capitals) and „Свързано лице“ as a yes or no. The rules themselves (which
// fields a type has, the ЕИК, the prefix of the VAT number, the postal code) are the ones of the contract
// (`createCounterpartySchema` of packages/shared); here they are only asked.
export type CounterpartyTextField =
  | 'name'
  | 'nameLatin'
  | 'eik'
  | 'vatNumber'
  | 'registrationNumber'
  | 'country'
  | 'street'
  | 'streetNumber'
  | 'city'
  | 'postalCode';
type OptionalField = Exclude<CounterpartyTextField, 'name'>;

export interface CounterpartyValues extends Readonly<Record<CounterpartyTextField, string>> {
  readonly type: CounterpartyType;
  readonly ibans: readonly string[];
  readonly related: boolean;
}

const OPTIONAL_FIELDS: readonly OptionalField[] = ['nameLatin', 'eik', 'vatNumber', 'registrationNumber', 'country', 'street', 'streetNumber', 'city', 'postalCode'];
// The fields a change of the type empties on the server unless they are sent again (`counterpartyAfterChanges`).
const FIELDS_OF_TYPE: readonly OptionalField[] = ['eik', 'vatNumber', 'registrationNumber', 'country'];
const WITH_COUNTRY: readonly CounterpartyType[] = ['eu_company', 'non_eu_company'];

const TEXT_FIELDS: readonly string[] = ['name', ...OPTIONAL_FIELDS];

/** Is the path of an error (ADR-001 §11) a field of the form? */
export function isFormField(path: string): boolean {
  return TEXT_FIELDS.includes(path);
}

/** Does a counterparty of this type have the field? A Bulgarian company and a person have no „Държава“: it is Bulgaria. */
export function hasField(type: CounterpartyType, field: CounterpartyTextField): boolean {
  if (field === 'country') return WITH_COUNTRY.includes(type);
  if (field === 'eik' || field === 'vatNumber' || field === 'registrationNumber') return COUNTERPARTY_ID_FIELDS[type].includes(field);
  return true;
}

export function emptyValues(type: CounterpartyType): CounterpartyValues {
  return {
    type, name: '', nameLatin: '', eik: '', vatNumber: '', registrationNumber: '', country: '', street: '', streetNumber: '', city: '', postalCode: '',
    ibans: [], related: false,
  };
}

// A counterparty is a related party while it has a start date and no end date.
function isRelated(c: Pick<Counterparty, 'relatedPartyFrom' | 'relatedPartyTo'>): boolean {
  return c.relatedPartyFrom !== null && c.relatedPartyTo === null;
}

export function valuesOf(c: Counterparty): CounterpartyValues {
  return {
    type: c.type,
    name: c.name,
    nameLatin: c.nameLatin ?? '',
    eik: c.eik ?? '',
    vatNumber: c.vatNumber ?? '',
    registrationNumber: c.registrationNumber ?? '',
    country: hasField(c.type, 'country') ? c.country : '',
    street: c.street ?? '',
    streetNumber: c.streetNumber ?? '',
    city: c.city ?? '',
    postalCode: c.postalCode ?? '',
    ibans: c.ibans,
    related: isRelated(c),
  };
}

// The field as the api keeps it: null for an empty one and for one the type does not have.
function stored(values: CounterpartyValues, field: OptionalField): string | null {
  const text = values[field].trim();
  return hasField(values.type, field) && text !== '' ? text : null;
}

// „Свързано лице“ ticked now: a related party from today on.
function relatedDates(related: boolean): Pick<CreateCounterpartyBody, 'relatedPartyFrom' | 'relatedPartyTo'> {
  return { relatedPartyFrom: related ? todaySofia() : null, relatedPartyTo: null };
}

/** Nothing is typed yet in the form of a new counterparty (the type alone is not something to lose). */
export function isUntouched(values: CounterpartyValues): boolean {
  return JSON.stringify(values) === JSON.stringify(emptyValues(values.type));
}

/** The body of POST /counterparties: the type, the name and every field that has a value. */
export function newCounterpartyOf(values: CounterpartyValues): CreateCounterpartyBody {
  const body: CreateCounterpartyBody = { type: values.type, name: values.name.trim(), ibans: [...values.ibans] };
  for (const field of OPTIONAL_FIELDS) {
    const value = stored(values, field);
    if (value !== null) body[field] = value;
  }
  return values.related ? { ...body, ...relatedDates(true) } : body;
}

/** What the contract refuses in the form, field by field, with its texts („Задължително поле“, „Невалиден ЕИК“, ...). */
export function fieldErrorsOfValues(values: CounterpartyValues): FieldError[] {
  const body = newCounterpartyOf(values);
  const parsed = createCounterpartySchema.safeParse(body);
  return parsed.success ? [] : fieldErrorsOf(createCounterpartySchema, parsed.error.issues, body);
}

/** The fields changed against the counterparty as it was opened, as PATCH takes them (ADR-002 §8: only the changed ones). */
export function changesOf(base: Counterparty, values: CounterpartyValues): CounterpartyChanges {
  const out: CounterpartyChanges = {};
  const typeChanged = values.type !== base.type;
  if (typeChanged) out.type = values.type;
  if (values.name.trim() !== base.name) out.name = values.name.trim();
  for (const field of OPTIONAL_FIELDS) {
    const mine = stored(values, field);
    if (typeChanged && FIELDS_OF_TYPE.includes(field)) {
      if (mine !== null) out[field] = mine;
    } else if (hasField(values.type, field) && mine !== base[field]) {
      out[field] = mine;
    }
  }
  if (values.ibans.join() !== base.ibans.join()) out.ibans = [...values.ibans];
  if (values.related !== isRelated(base)) Object.assign(out, relatedDates(values.related));
  return out;
}

/** The counterparty as a colleague left it, with what I changed against the one I opened put over it. */
export function withMyChanges(base: Counterparty, mine: CounterpartyValues, theirs: Counterparty): CounterpartyValues {
  const opened = valuesOf(base);
  const next = valuesOf(theirs);
  const text = (field: CounterpartyTextField): string => (mine[field] === opened[field] ? next[field] : mine[field]);
  return {
    type: mine.type === opened.type ? next.type : mine.type,
    name: text('name'), nameLatin: text('nameLatin'), eik: text('eik'), vatNumber: text('vatNumber'),
    registrationNumber: text('registrationNumber'), country: text('country'), street: text('street'),
    streetNumber: text('streetNumber'), city: text('city'), postalCode: text('postalCode'),
    ibans: mine.ibans.join() === opened.ibans.join() ? next.ibans : mine.ibans,
    related: mine.related === opened.related ? next.related : mine.related,
  };
}
