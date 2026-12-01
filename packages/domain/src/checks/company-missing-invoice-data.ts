import type { Check, FindingDraft } from './check.ts';

// The first check (INV-84): the data of the company an invoice must carry.
//
// ЗДДС чл. 114, ал. 1 (https://lex.bg/laws/ldoc/2135533201, read 01.12.2026): "Фактурата задължително съдържа: ...
//   4. име и адрес на доставчика;
//   5. идентификационен номер по чл. 94, ал. 2 ... на доставчика, съответно номера по чл. 84 от
//      Данъчно-осигурителния процесуален кодекс - когато доставчикът е нерегистрирано по този закон лице;
//   7. име и адрес на получателя по доставката;
//   8. идентификационен номер по чл. 94, ал. 2 ... на получателя, съответно номера по чл. 84 от
//      Данъчно-осигурителния процесуален кодекс - когато получателят е нерегистрирано по този закон лице ..."
// The company is the supplier on what it issues (т. 4 and 5) and the recipient on what it receives (т. 7 and 8). The
// number of чл. 84 ДОПК is the ЕИК; the number of чл. 94, ал. 2 is the VAT number, asked only when the company has a
// VAT registration. A missing field is a warning, the save of the company is not refused (ADR-012 "Последици").

// The fields in the order of the table of INV-84 "Какво правим", each with its word in the text.
const FIELDS = [
  ['name', 'име'],
  ['eik', 'ЕИК'],
  ['street', 'улица'],
  ['city', 'град'],
  ['postalCode', 'пощенски код'],
  ['country', 'държава'],
  ['vatNumber', 'ДДС номер'],
] as const;

export type CompanyInvoiceField = (typeof FIELDS)[number][0];

export interface CompanyInvoiceData {
  readonly name: string | null;
  readonly eik: string | null;
  readonly street: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly country: string | null;
  readonly vatNumber: string | null;
  // "ДДС регистрация от", 'YYYY-MM-DD'; empty when the company is not registered for VAT.
  readonly vatRegisteredFrom: string | null;
}

export interface CompanyMissingInvoiceDataInput {
  readonly companyId: string;
  // A check on the level of the company has no period.
  readonly period: null;
  readonly company: CompanyInvoiceData;
}

// A type, not an interface: the details of every finding are stored as one JSON object (`Record<string, unknown>`).
export type MissingInvoiceDataDetails = {
  readonly missingFields: readonly CompanyInvoiceField[];
};

export const COMPANY_MISSING_INVOICE_DATA = 'company.missing-invoice-data';

function isEmpty(value: string | null): boolean {
  return value === null || value.trim() === '';
}

function isMissing(field: CompanyInvoiceField, company: CompanyInvoiceData): boolean {
  // The VAT number is asked only of a company with a VAT registration.
  if (field === 'vatNumber') return !isEmpty(company.vatRegisteredFrom) && isEmpty(company.vatNumber);
  return isEmpty(company[field]);
}

function messageOf(missing: readonly CompanyInvoiceField[]): string {
  if (missing.length === 1 && missing[0] === 'vatNumber') return 'Липсва ДДС номер';
  const words = FIELDS.filter(([field]) => missing.includes(field)).map(([, word]) => word);
  return `Липсват данни за фактура: ${words.join(', ')}`;
}

// One warning per company, with the company id as the key: the fields that are missing change the text and the
// details of the same finding, not its key (ADR-010 правило 1).
export const companyMissingInvoiceData: Check<CompanyMissingInvoiceDataInput, MissingInvoiceDataDetails> = {
  code: COMPANY_MISSING_INVOICE_DATA,
  // The data an invoice must carry by ЗДДС чл. 114.
  stream: 'vat',
  run({ companyId, company }): FindingDraft<MissingInvoiceDataDetails>[] {
    const missingFields = FIELDS.map(([field]) => field).filter((field) => isMissing(field, company));
    if (missingFields.length === 0) return [];
    return [
      {
        checkCode: COMPANY_MISSING_INVOICE_DATA,
        fingerprint: companyId,
        severity: 'warning',
        source: 'rule',
        entityType: 'company',
        entityId: companyId,
        period: null,
        message: messageOf(missingFields),
        details: { missingFields },
      },
    ];
  },
};
