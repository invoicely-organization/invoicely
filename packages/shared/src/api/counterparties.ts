import { z } from 'zod';
import { BANK_ACCOUNT_EXISTS_MESSAGE, INVALID_IBAN_MESSAGE, ibanInputSchema } from './bank-accounts.ts';
import { COUNTRY_CODE, HOME_COUNTRY, isEuCountry, vatPrefixOf } from './countries.ts';
import { DOCUMENT_FIELD_ERROR_MESSAGES, tooLongMessage, userRefSchema } from './documents.ts';
import { isValidEik, vatNumberOf } from './eik.ts';
import {
  REQUIRED_FIELD_MESSAGE,
  companyParamsSchema,
  listOf,
  listQuerySchema,
  localDateSchema,
  momentSchema,
  requiredOr,
  uuidSchema,
  versionSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';
import { latinOf } from './transliteration.ts';

// The counterparties of a company (INV-132; ADR-003 §5 `counterparties`, `counterparty_ibans`, `vies_checks`; ADR-012
// §1 т. 4; ADR-002 §9 "Контрагенти"). Owned by `counterparties` (ADR-011, L1). A counterparty is the recipient of an
// issued invoice: its name and address (ЗДДС чл. 114, ал. 1, т. 7) and its identification number (т. 8: the VAT number
// by чл. 94, ал. 2, the number of another member state, or the number the state of the recipient asks for); ЗСч чл. 6,
// ал. 1, т. 3 asks for the name, the address and the ЕИК of the recipient on a document to an outside party (lex.bg,
// read on 01.12.2026). The address is not required to save a counterparty, as with a company (INV-82): a missing part
// stops the issue of an invoice, not the save. The counterparties belong to the company (ADR-003 §5, decision of
// 26.11.2026).

// The type of a counterparty (INV-132 "Полетата"). The api keeps it as `is_person` and `country` (ADR-003 §5) and
// gives it back by `counterpartyTypeOf`.
export const COUNTERPARTY_TYPES = ['bg_company', 'eu_company', 'non_eu_company', 'person'] as const;
export type CounterpartyType = (typeof COUNTERPARTY_TYPES)[number];
export const DEFAULT_COUNTERPARTY_TYPE: CounterpartyType = 'bg_company';

// The identifiers of a counterparty and the types that have each (INV-132 "Полетата"; the fields INV-138 shows): the
// ЕИК only for a Bulgarian company; the VAT number for a company of BG or another member state (VIES checks only these);
// the registration number only outside the EU (ЗДДС чл. 114, ал. 1, т. 8: "друг номер за идентификация"); a person
// has none (no ЕГН: INV-132 "Извън обхвата").
export type CounterpartyIdField = 'eik' | 'vatNumber' | 'registrationNumber';
export const COUNTERPARTY_ID_FIELDS: Readonly<Record<CounterpartyType, readonly CounterpartyIdField[]>> = {
  bg_company: ['eik', 'vatNumber'],
  eu_company: ['vatNumber'],
  non_eu_company: ['registrationNumber'],
  person: [],
};
const ID_FIELDS: readonly CounterpartyIdField[] = ['eik', 'vatNumber', 'registrationNumber'];

// The kind of the identifier for SAF-T (ADR-003 §5, ADR-012 §1): 10 ЕИК, 11 a VAT number of the EU, 12 a registration
// number outside the EU, 14 a company of the EU without a VAT number, 15 no identification.
export const COUNTERPARTY_ID_TYPES = [10, 11, 12, 14, 15] as const;
export type CounterpartyIdType = (typeof COUNTERPARTY_ID_TYPES)[number];

export const COUNTERPARTY_NAME_MAX_LENGTH = 200;
// SAF-T identifiers are up to 35 characters (ADR-012 §2).
export const REGISTRATION_NUMBER_MAX_LENGTH = 35;
export const ADDRESS_PART_MAX_LENGTH = 100;
// The list answers pages of 100 (INV-132 "Маршрути").
export const COUNTERPARTIES_PAGE_SIZE = 100;

// The texts of the errors (INV-132 "Текстовете на грешките"; "Задължително поле" is REQUIRED_FIELD_MESSAGE of
// primitives.ts, "Невалиден IBAN" and "Тази сметка вече е добавена" are the texts of the bank accounts of INV-92). The
// texts the task does not give are the ones of the same rule elsewhere in the contract (a long text, a date, a VAT
// number, the postal code of INV-82) or name the choice to make.
export const COUNTERPARTY_MESSAGES = {
  invalidEik: 'Невалиден ЕИК',
  vatNumberNotBgEik: 'ДДС номерът трябва да е BG и ЕИК-ът',
  invalidVatNumber: DOCUMENT_FIELD_ERROR_MESSAGES.INVALID_VAT_NUMBER,
  invalidIban: INVALID_IBAN_MESSAGE,
  ibanTwice: BANK_ACCOUNT_EXISTS_MESSAGE,
  notForType: 'Този вид контрагент няма това поле',
  type: 'Избери вид контрагент',
  country: 'Избери държава от списъка',
  countryBg: 'Българската фирма е от България',
  countryEu: 'Избери държава от ЕС без България',
  countryNonEu: 'Избери държава извън ЕС',
  postalCodeBg: 'Пощенският код е 4 цифри',
  invalidDate: DOCUMENT_FIELD_ERROR_MESSAGES.INVALID_DATE,
  relatedPartyToBeforeFrom: 'Датата „до“ е преди датата „от“',
  // The messages of the codes of the routes.
  exists: 'Контрагентът вече съществува',
  vatNumberMissing: 'Контрагентът няма ДДС номер',
  viesUnavailable: 'VIES не отговаря, опитай пак',
  notFound: 'Контрагентът не е намерен',
  versionConflict: 'Контрагентът е променен от друг',
} as const;

// "ДДС номерът трябва да започва с DE" (К4): the VAT number of a company of the EU starts with the prefix of its country.
export function vatNumberPrefixMessage(prefix: string): string {
  return `ДДС номерът трябва да започва с ${prefix}`;
}

// The codes of the field errors in `details.fields` of VALIDATION_FAILED (ADR-001 §11); "INVALID_IBAN" is the code of
// the IBAN of INV-92.
export const COUNTERPARTY_FIELD_CODES = {
  required: 'REQUIRED',
  invalidEik: 'INVALID_EIK',
  vatNumberNotBgEik: 'VAT_NUMBER_NOT_BG_EIK',
  vatNumberPrefix: 'VAT_NUMBER_WRONG_PREFIX',
  invalidVatNumber: 'INVALID_VAT_NUMBER',
  notForType: 'NOT_FOR_TYPE',
  country: 'COUNTRY_NOT_ALLOWED',
  postalCode: 'INVALID_POSTAL_CODE',
  ibanTwice: 'DUPLICATE_IBAN',
  relatedPartyTo: 'RELATED_PARTY_TO_BEFORE_FROM',
} as const;

// The VAT number of a company of the EU: the prefix of the country and 2 to 12 letters or digits (INV-132 "Полетата").
const EU_VAT_NUMBER = /^[A-Z]{2}[A-Z0-9]{2,12}$/;
// The Bulgarian postal code: 4 digits (INV-132 "Полетата"; the rule of the company, INV-82).
const BG_POSTAL_CODE = /^\d{4}$/;
const EIK_FORMAT = /^\d{9}(\d{4})?$/;

// ---------------------------------------------------------------------------------------------------------------
// The fields as they come in.

// Missing stays missing (a PATCH leaves the field as it is); null, empty or spaces is null (no value).
function emptyToNull(value: string | null | undefined): string | null | undefined {
  return value === '' ? null : value;
}

// An optional text: trimmed, up to `max` characters.
function optionalText(max: number) {
  return z.string().trim().max(max, tooLongMessage(max)).nullable().optional().transform(emptyToNull);
}

// An identifier as typed: without spaces, in capitals ("de 999000138" is "DE999000138").
const identifierInputSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, '').toUpperCase())
  .nullable()
  .optional()
  .transform(emptyToNull);

// A country: the code of 2 letters, in capitals.
const countryInputSchema = z
  .string()
  .trim()
  .toUpperCase()
  .nullable()
  .optional()
  .transform(emptyToNull)
  .refine((v) => v === null || v === undefined || COUNTRY_CODE.test(v), COUNTERPARTY_MESSAGES.country);

// A date: YYYY-MM-DD.
const dateInputSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform(emptyToNull)
  .refine((v) => v === null || v === undefined || localDateSchema.safeParse(v).success, COUNTERPARTY_MESSAGES.invalidDate);

const typeInputSchema = z.enum(COUNTERPARTY_TYPES, { error: requiredOr(COUNTERPARTY_MESSAGES.type) });

const nameInputSchema = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .trim()
  .min(1, REQUIRED_FIELD_MESSAGE)
  .max(COUNTERPARTY_NAME_MAX_LENGTH, tooLongMessage(COUNTERPARTY_NAME_MAX_LENGTH));

// The fields of a counterparty, shared by the creation and the change.
const counterpartyInputFields = {
  nameLatin: optionalText(COUNTERPARTY_NAME_MAX_LENGTH),
  eik: identifierInputSchema,
  vatNumber: identifierInputSchema,
  registrationNumber: optionalText(REGISTRATION_NUMBER_MAX_LENGTH),
  country: countryInputSchema,
  street: optionalText(ADDRESS_PART_MAX_LENGTH),
  streetNumber: optionalText(ADDRESS_PART_MAX_LENGTH),
  city: optionalText(ADDRESS_PART_MAX_LENGTH),
  postalCode: optionalText(ADDRESS_PART_MAX_LENGTH),
  region: optionalText(ADDRESS_PART_MAX_LENGTH),
  relatedPartyFrom: dateInputSchema,
  relatedPartyTo: dateInputSchema,
};

// ---------------------------------------------------------------------------------------------------------------
// The rules between the fields.

type Draft = {
  type: CounterpartyType;
  eik?: string | null | undefined;
  vatNumber?: string | null | undefined;
  registrationNumber?: string | null | undefined;
  country?: string | null | undefined;
  postalCode?: string | null | undefined;
  ibans?: readonly string[] | undefined;
  relatedPartyFrom?: string | null | undefined;
  relatedPartyTo?: string | null | undefined;
};

function present(value: string | null | undefined): value is string {
  return value !== null && value !== undefined;
}

// Bulgaria for a Bulgarian company and, unless given, for a person (INV-138 shows no country for either).
function countryOf(c: Draft): string | null {
  if (present(c.country)) return c.country;
  return c.type === 'bg_company' || c.type === 'person' ? HOME_COUNTRY : null;
}

// The same IBAN twice in the list (К6): the second one is "Тази сметка вече е добавена".
function checkIbansOnce(ibans: readonly string[] | undefined, ctx: z.RefinementCtx): void {
  (ibans ?? []).forEach((iban, i, all) => {
    if (all.indexOf(iban) < i) {
      ctx.addIssue({
        code: 'custom',
        path: ['ibans', i],
        message: COUNTERPARTY_MESSAGES.ibanTwice,
        params: { code: COUNTERPARTY_FIELD_CODES.ibanTwice },
        input: iban,
      });
    }
  });
}

// The rules of "Полетата" that need more than one field. One function for the creation and for a counterparty after a
// PATCH (`counterpartyAfterChanges`), so the api and the mock check both the same way.
function checkCounterparty(c: Draft, ctx: z.RefinementCtx): void {
  const refuse = (field: keyof Draft, message: string, code: string) =>
    ctx.addIssue({ code: 'custom', path: [field], message, params: { code }, input: c[field] });
  const codes = COUNTERPARTY_FIELD_CODES;
  const messages = COUNTERPARTY_MESSAGES;

  // К5 and "при другите го няма": an identifier the type does not have is refused; an empty one is no value.
  const own = COUNTERPARTY_ID_FIELDS[c.type];
  for (const field of ID_FIELDS) {
    if (!own.includes(field) && present(c[field])) refuse(field, messages.notForType, codes.notForType);
  }

  const country = countryOf(c);
  if (c.type === 'bg_company') {
    // К2, К3: the ЕИК with its check digits; the VAT number is BG and the first 9 digits of the ЕИК.
    if (!present(c.eik)) refuse('eik', REQUIRED_FIELD_MESSAGE, codes.required);
    else if (!isValidEik(c.eik)) refuse('eik', messages.invalidEik, codes.invalidEik);
    else if (present(c.vatNumber) && c.vatNumber !== vatNumberOf(c.eik.slice(0, 9))) {
      refuse('vatNumber', messages.vatNumberNotBgEik, codes.vatNumberNotBgEik);
    }
    if (present(c.country) && c.country !== HOME_COUNTRY) refuse('country', messages.countryBg, codes.country);
  } else if (c.type === 'eu_company') {
    // К4: a member state other than BG; the VAT number starts with its prefix (EL for GR), then 2 to 12 letters or digits.
    // A country that is not a code of 2 letters is refused by its own field.
    if (country === null) refuse('country', REQUIRED_FIELD_MESSAGE, codes.required);
    else if (!isEuCountry(country) || country === HOME_COUNTRY) {
      if (COUNTRY_CODE.test(country)) refuse('country', messages.countryEu, codes.country);
    } else if (present(c.vatNumber)) {
      const prefix = vatPrefixOf(country) ?? country;
      if (!c.vatNumber.startsWith(prefix)) refuse('vatNumber', vatNumberPrefixMessage(prefix), codes.vatNumberPrefix);
      else if (!EU_VAT_NUMBER.test(c.vatNumber)) refuse('vatNumber', messages.invalidVatNumber, codes.invalidVatNumber);
    }
  } else if (c.type === 'non_eu_company') {
    if (country === null) refuse('country', REQUIRED_FIELD_MESSAGE, codes.required);
    else if (isEuCountry(country)) refuse('country', messages.countryNonEu, codes.country);
  }

  if (country === HOME_COUNTRY && present(c.postalCode) && !BG_POSTAL_CODE.test(c.postalCode)) {
    refuse('postalCode', messages.postalCodeBg, codes.postalCode);
  }

  checkIbansOnce(c.ibans, ctx);

  // К7: "до" is not before "от" (YYYY-MM-DD compares as text).
  if (present(c.relatedPartyFrom) && present(c.relatedPartyTo) && c.relatedPartyTo < c.relatedPartyFrom) {
    refuse('relatedPartyTo', messages.relatedPartyToBeforeFrom, codes.relatedPartyTo);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The answers.

// The last check in VIES of the current VAT number (ADR-003 §5 `vies_checks`): null when it has none. `returnedName` is
// the name VIES gave, null when it gave none.
export const viesCheckSchema = z.object({
  valid: z.boolean(),
  checkedAt: momentSchema,
  vatNumber: z.string(),
  returnedName: z.string().nullable(),
});
export type ViesCheck = z.infer<typeof viesCheckSchema>;

export const lastViesCheckSchema = viesCheckSchema.omit({ vatNumber: true });
export type LastViesCheck = z.infer<typeof lastViesCheckSchema>;

// A counterparty in an answer. A field without a value is null; `ibans` are without spaces and in capitals; `idType`
// is derived by `counterpartyIdTypeOf`; `lastViesCheck` is of the current `vatNumber`.
export const counterpartySchema = z.object({
  id: uuidSchema,
  type: z.enum(COUNTERPARTY_TYPES),
  idType: z.literal(COUNTERPARTY_ID_TYPES),
  name: z.string().min(1).max(COUNTERPARTY_NAME_MAX_LENGTH),
  nameLatin: z.string().nullable(),
  eik: z.string().regex(EIK_FORMAT).nullable(),
  vatNumber: z.string().nullable(),
  registrationNumber: z.string().nullable(),
  country: z.string().regex(COUNTRY_CODE),
  street: z.string().nullable(),
  streetNumber: z.string().nullable(),
  city: z.string().nullable(),
  postalCode: z.string().nullable(),
  region: z.string().nullable(),
  ibans: z.array(z.string()),
  relatedPartyFrom: localDateSchema.nullable(),
  relatedPartyTo: localDateSchema.nullable(),
  lastViesCheck: lastViesCheckSchema.nullable(),
  version: versionSchema,
});
export type Counterparty = z.infer<typeof counterpartySchema>;

// The details of 409 COUNTERPARTY_EXISTS: the counterparty with the same ЕИК or VAT number, for the link to it.
export const counterpartyExistsDetailsSchema = z.object({ existingId: uuidSchema });

// The details of 409 VERSION_CONFLICT: the current counterparty, who changed it and when (ADR-002 §8; ADR-001 §11
// "Контрагентът е променен от Мария Тестова в 14:05").
export const counterpartyVersionConflictDetailsSchema = z.object({
  current: counterpartySchema,
  changedBy: userRefSchema,
  changedAt: momentSchema,
});

// ---------------------------------------------------------------------------------------------------------------
// The bodies.

// The body of POST /counterparties. Its output is the counterparty to save: every field without a value is null, the
// country of a Bulgarian company (and of a person without one) is BG, the IBANs are without spaces and in capitals.
export const createCounterpartySchema = z
  .object({
    type: typeInputSchema.default(DEFAULT_COUNTERPARTY_TYPE),
    name: nameInputSchema,
    ...counterpartyInputFields,
    ibans: z.array(ibanInputSchema).default([]),
  })
  .superRefine(checkCounterparty)
  .transform((c) => ({
    type: c.type,
    name: c.name,
    nameLatin: c.nameLatin ?? null,
    eik: c.eik ?? null,
    vatNumber: c.vatNumber ?? null,
    registrationNumber: c.registrationNumber ?? null,
    country: countryOf(c) ?? HOME_COUNTRY,
    street: c.street ?? null,
    streetNumber: c.streetNumber ?? null,
    city: c.city ?? null,
    postalCode: c.postalCode ?? null,
    region: c.region ?? null,
    ibans: c.ibans,
    relatedPartyFrom: c.relatedPartyFrom ?? null,
    relatedPartyTo: c.relatedPartyTo ?? null,
  }));
export type CreateCounterpartyInput = z.input<typeof createCounterpartySchema>;
export type NewCounterparty = z.output<typeof createCounterpartySchema>;

// The body of PATCH /counterparties/{counterpartyId}: the changed fields with the `version` the client read (ADR-002
// §8; an old one answers 409 VERSION_CONFLICT). A missing field is not changed; null or empty clears it; `ibans` is the
// whole new list. The schema sees only the body, so the rules between the fields are checked on the counterparty after
// the change: the api and the mock parse `counterpartyAfterChanges(current, changes)` with `createCounterpartySchema`.
export const updateCounterpartySchema = z
  .object({
    version: versionSchema,
    type: typeInputSchema.optional(),
    name: nameInputSchema.optional(),
    ...counterpartyInputFields,
    ibans: z.array(ibanInputSchema).optional(),
  })
  .superRefine((c, ctx) => checkIbansOnce(c.ibans, ctx));
export type UpdateCounterpartyInput = z.input<typeof updateCounterpartySchema>;
export type CounterpartyChanges = z.output<typeof updateCounterpartySchema>;

// The counterparty after a PATCH, as a body of the creation. A change of the type drops the stored identifiers and
// country, as the form of the new type does not show them (INV-138 К3): the body gives the new ones.
export function counterpartyAfterChanges(current: Counterparty, changes: CounterpartyChanges): CreateCounterpartyInput {
  const sameType = changes.type === undefined || changes.type === current.type;
  const stored = <K extends 'nameLatin' | 'street' | 'streetNumber' | 'city' | 'postalCode' | 'region' | 'relatedPartyFrom' | 'relatedPartyTo'>(
    field: K,
  ) => (changes[field] === undefined ? current[field] : changes[field]);
  const storedOfType = <K extends CounterpartyIdField | 'country'>(field: K) =>
    changes[field] !== undefined ? changes[field] : sameType ? current[field] : null;
  return {
    type: changes.type ?? current.type,
    name: changes.name ?? current.name,
    nameLatin: stored('nameLatin'),
    eik: storedOfType('eik'),
    vatNumber: storedOfType('vatNumber'),
    registrationNumber: storedOfType('registrationNumber'),
    country: storedOfType('country'),
    street: stored('street'),
    streetNumber: stored('streetNumber'),
    city: stored('city'),
    postalCode: stored('postalCode'),
    region: stored('region'),
    ibans: changes.ibans ?? current.ibans,
    relatedPartyFrom: stored('relatedPartyFrom'),
    relatedPartyTo: stored('relatedPartyTo'),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The rules the api and the mock share.

// The kind of the identifier for SAF-T (К11; ADR-012 §1): a Bulgarian company 10; a company of the EU with a VAT number
// 11, without one 14; a company outside the EU with a registration number 12, without one 15; a person 15.
export function counterpartyIdTypeOf(
  c: Pick<NewCounterparty, 'type' | 'vatNumber' | 'registrationNumber'>,
): CounterpartyIdType {
  switch (c.type) {
    case 'bg_company':
      return 10;
    case 'eu_company':
      return c.vatNumber === null ? 14 : 11;
    case 'non_eu_company':
      return c.registrationNumber === null ? 15 : 12;
    case 'person':
      return 15;
  }
}

// The type of a stored counterparty (ADR-003 §5 `is_person`, `country`): a person; a company of BG, of another member
// state or outside the EU.
export function counterpartyTypeOf(c: { readonly isPerson: boolean; readonly country: string }): CounterpartyType {
  if (c.isPerson) return 'person';
  if (c.country === HOME_COUNTRY) return 'bg_company';
  return isEuCountry(c.country) ? 'eu_company' : 'non_eu_company';
}

// The terms of `q` (INV-132 "Маршрути": "без значение главни или малки букви"): the text in small letters and its Latin
// transliteration (Закон за транслитерацията; "кун" finds "Kunde GmbH", INV-138 К13). Empty for an empty `q`.
export function counterpartySearchTerms(q: string): string[] {
  const text = q.trim().toLocaleLowerCase('bg');
  if (text === '') return [];
  const latin = latinOf(text);
  return latin === text ? [text] : [text, latin];
}

// Whether a counterparty matches `q`: its name, ЕИК or VAT number contains one of the terms of `q`, in small letters.
export function counterpartyMatches(c: Pick<Counterparty, 'name' | 'eik' | 'vatNumber'>, q: string): boolean {
  const terms = counterpartySearchTerms(q);
  const values = [c.name, c.eik ?? '', c.vatNumber ?? ''].map((v) => v.toLocaleLowerCase('bg'));
  return terms.length === 0 || terms.some((term) => values.some((v) => v.includes(term)));
}

// The order of the list: by name, the Cyrillic alphabet first, then the Latin one (INV-143 К6; the collation of "bg").
export function compareCounterpartyNames(a: Pick<Counterparty, 'name'>, b: Pick<Counterparty, 'name'>): number {
  return a.name.localeCompare(b.name, 'bg');
}

// ---------------------------------------------------------------------------------------------------------------
// The routes.

// The query of the list: `q` (see `counterpartySearchTerms`) and the cursor; pages of 100, by name.
export const counterpartiesQuerySchema = listQuerySchema.extend({
  q: z.string().trim().max(COUNTERPARTY_NAME_MAX_LENGTH).optional(),
});

export const counterpartyParamsSchema = companyParamsSchema.extend({ counterpartyId: uuidSchema });

const IDEMPOTENCY_ERRORS = ['IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED'] as const;

export const listCounterparties = {
  name: 'listCounterparties',
  method: 'GET',
  path: '/companies/{companyId}/counterparties',
  module: 'counterparties',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: counterpartiesQuerySchema,
  response: listOf(counterpartySchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// 409 COUNTERPARTY_EXISTS with `details.existingId` when the company has a counterparty with the same ЕИК or VAT number.
export const createCounterparty = {
  name: 'createCounterparty',
  method: 'POST',
  path: '/companies/{companyId}/counterparties',
  module: 'counterparties',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: createCounterpartySchema,
  response: counterpartySchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', ...IDEMPOTENCY_ERRORS, 'COUNTERPARTY_EXISTS'],
} as const satisfies ApiRoute;

export const getCounterparty = {
  name: 'getCounterparty',
  method: 'GET',
  path: '/companies/{companyId}/counterparties/{counterpartyId}',
  module: 'counterparties',
  access: 'read',
  idempotencyKey: false,
  params: counterpartyParamsSchema,
  response: counterpartySchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;

export const updateCounterparty = {
  name: 'updateCounterparty',
  method: 'PATCH',
  path: '/companies/{companyId}/counterparties/{counterpartyId}',
  module: 'counterparties',
  access: 'write',
  idempotencyKey: false,
  params: counterpartyParamsSchema,
  body: updateCounterpartySchema,
  response: counterpartySchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'COUNTERPARTY_EXISTS'],
} as const satisfies ApiRoute;

// Checks the VAT number of the counterparty in VIES and keeps the answer as evidence (`vies_checks`, 201). VIES that
// does not answer in 5 seconds or answers with an error is 503 VIES_UNAVAILABLE and nothing is kept; a counterparty
// without a VAT number is 422 VAT_NUMBER_MISSING.
export const checkCounterpartyVies = {
  name: 'checkCounterpartyVies',
  method: 'POST',
  path: '/companies/{companyId}/counterparties/{counterpartyId}/vies-check',
  module: 'counterparties',
  access: 'write',
  idempotencyKey: true,
  params: counterpartyParamsSchema,
  response: viesCheckSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', ...IDEMPOTENCY_ERRORS, 'VAT_NUMBER_MISSING', 'VIES_UNAVAILABLE'],
} as const satisfies ApiRoute;
