// The tables of module counterparties (ADR-011, L1): `counterparties`, `counterparty_ibans` and `vies_checks` (INV-143;
// ADR-003 §5, the columns of the address in parts as `companies` has them, ADR-003 §3). The counterparties belong to the
// company (ADR-003 §5, decision of 26.11.2026). The foreign keys to app.companies, the collation of the list, RLS, the
// grants and the audit trigger are in the SQL migration, so this schema does not import the tables of another module.
import { COUNTERPARTY_ID_TYPES } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, integer, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, rowColumns } from '../app-schema.js';

// "Контрагент" (Речник): the client or the supplier of a company. One ЕИК and one VAT number once in a company, when
// they are given (Postgres lets several rows have none); the same in another company is allowed (INV-143 К4). The type
// of the contract (INV-132) is kept as `is_person` and `country` (ADR-003 §5); `id_type` is the kind of the identifier
// for SAF-T, derived by the api (ADR-003 §5, ADR-012 §1).
export const counterparties = app.table(
  'counterparties',
  {
    ...editableRowColumns(),
    // Who made the last change; with updated_at it is the "кой и кога" of a 409 VERSION_CONFLICT (ADR-002 §8).
    updatedBy: uuid('updated_by'),
    companyId: uuid('company_id').notNull(),
    name: text('name').notNull(),
    nameLatin: text('name_latin'),
    eik: text('eik'),
    vatNumber: text('vat_number'),
    idType: integer('id_type').notNull(),
    registrationNumber: text('registration_number'),
    // ISO 3166-1 alpha-2 (ADR-003 §3).
    country: text('country').notNull(),
    street: text('street'),
    streetNo: text('street_no'),
    city: text('city'),
    postalCode: text('postal_code'),
    region: text('region'),
    isPerson: boolean('is_person').notNull().default(false),
    // "Свързано лице" with the dates from and to (ADR-003 §5).
    relatedPartyFrom: date('related_party_from', { mode: 'string' }),
    relatedPartyTo: date('related_party_to', { mode: 'string' }),
  },
  (t) => [
    unique('counterparties_company_id_eik_key').on(t.companyId, t.eik),
    unique('counterparties_company_id_vat_number_key').on(t.companyId, t.vatNumber),
    // The key the IBANs and the checks in VIES point to (ADR-003 §1: "Връзките между такива таблици са съставни").
    unique('counterparties_company_id_id_key').on(t.companyId, t.id),
    check('counterparties_id_type_check', sql`${sql.identifier(t.idType.name)} in (${sql.raw(COUNTERPARTY_ID_TYPES.join(', '))})`),
    check('counterparties_name_check', sql`length(${sql.identifier(t.name.name)}) between 1 and 200`),
    check('counterparties_eik_check', sql`${sql.identifier(t.eik.name)} ~ '^[0-9]{9}([0-9]{4})?$'`),
    check('counterparties_vat_number_check', sql`${sql.identifier(t.vatNumber.name)} ~ '^[A-Z]{2}[A-Z0-9]{2,12}$'`),
    check('counterparties_country_check', sql`${sql.identifier(t.country.name)} ~ '^[A-Z]{2}$'`),
    // A person has no ЕИК, VAT number or registration number (INV-132 "Полетата": no ЕГН either).
    check(
      'counterparties_person_check',
      sql`not ${sql.identifier(t.isPerson.name)} or (${sql.identifier(t.eik.name)} is null and ${sql.identifier(t.vatNumber.name)} is null and ${sql.identifier(t.registrationNumber.name)} is null)`,
    ),
    check(
      'counterparties_related_party_check',
      sql`${sql.identifier(t.relatedPartyTo.name)} >= ${sql.identifier(t.relatedPartyFrom.name)}`,
    ),
  ],
);

// The IBANs of a counterparty, for matching the bank transactions (ADR-003 §5). A PATCH gives the whole list; the
// rows not in it are deleted, the new ones added (INV-143 К8).
export const counterpartyIbans = app.table(
  'counterparty_ibans',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    counterpartyId: uuid('counterparty_id').notNull(),
    iban: text('iban').notNull(),
  },
  (t) => [
    unique('counterparty_ibans_company_id_counterparty_id_iban_key').on(t.companyId, t.counterpartyId, t.iban),
    // The counterparty of an IBAN of a bank transaction (ADR-003 §5: "За съпоставяне на банковите движения").
    index('counterparty_ibans_company_id_iban_idx').on(t.companyId, t.iban),
    foreignKey({
      name: 'counterparty_ibans_counterparty_fk',
      columns: [t.companyId, t.counterpartyId],
      foreignColumns: [counterparties.companyId, counterparties.id],
    }),
    check('counterparty_ibans_iban_check', sql`${sql.identifier(t.iban.name)} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
  ],
);

// One check of a VAT number in VIES and its answer, kept as the evidence for the documents of the company (ADR-003 §5).
// Only added, never changed: app_api has no UPDATE or DELETE on it (the SQL migration).
export const viesChecks = app.table(
  'vies_checks',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    counterpartyId: uuid('counterparty_id').notNull(),
    // The number that was checked: the VAT number of the counterparty at the time of the check.
    vatNumber: text('vat_number').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
    valid: boolean('valid').notNull(),
    // The name VIES gave; empty when it gave none.
    returnedName: text('returned_name'),
  },
  (t) => [
    foreignKey({
      name: 'vies_checks_counterparty_fk',
      columns: [t.companyId, t.counterpartyId],
      foreignColumns: [counterparties.companyId, counterparties.id],
    }),
    // The last check of a number of a counterparty (lastViesCheck, getForSnapshot).
    index('vies_checks_company_id_counterparty_id_checked_at_idx').on(t.companyId, t.counterpartyId, t.checkedAt),
    check('vies_checks_vat_number_check', sql`${sql.identifier(t.vatNumber.name)} ~ '^[A-Z]{2}[A-Z0-9]{2,12}$'`),
  ],
);
