import type { CounterpartyIdType } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';

// The queries of module counterparties on its tables counterparties, counterparty_ibans and vies_checks, private
// to the module. RLS shows the rows of the company of the transaction only, and only to a
// user with an access to it; every query also names the company.

// A counterparty as stored, with its IBANs (the older first) and the last check in VIES of its current VAT number.
export interface CounterpartyRow {
  readonly id: string;
  readonly name: string;
  readonly nameLatin: string | null;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  readonly idType: CounterpartyIdType;
  readonly registrationNumber: string | null;
  readonly country: string;
  readonly street: string | null;
  readonly streetNumber: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly region: string | null;
  readonly isPerson: boolean;
  readonly relatedPartyFrom: string | null;
  readonly relatedPartyTo: string | null;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedById: string;
  readonly ibans: string[];
  readonly viesValid: boolean | null;
  readonly viesCheckedAt: Date | null;
  readonly viesReturnedName: string | null;
}

const SELECT = `select c.id::text as id, c.name, c.name_latin as "nameLatin", c.eik, c.vat_number as "vatNumber",
    c.id_type as "idType", c.registration_number as "registrationNumber", c.country, c.street,
    c.street_no as "streetNumber", c.city, c.postal_code as "postalCode", c.region, c.is_person as "isPerson",
    c.related_party_from::text as "relatedPartyFrom", c.related_party_to::text as "relatedPartyTo", c.version,
    c.updated_at as "updatedAt", coalesce(c.updated_by, c.created_by)::text as "updatedById",
    coalesce((select array_agg(i.iban order by i.created_at, i.iban) from app.counterparty_ibans i
               where i.company_id = c.company_id and i.counterparty_id = c.id), '{}') as ibans,
    v.valid as "viesValid", v.checked_at as "viesCheckedAt", v.returned_name as "viesReturnedName"
  from app.counterparties c
  left join lateral (
    select x.valid, x.checked_at, x.returned_name from app.vies_checks x
     where x.company_id = c.company_id and x.counterparty_id = c.id and x.vat_number = c.vat_number
     order by x.checked_at desc, x.id desc limit 1
  ) v on true`;

// Every change of the counterparties of one company waits here for the one before it, until the end of its
// transaction: of two counterparties with one ЕИК at the same time the second sees the first.
export async function lockCounterparties(tx: CompanyTx): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.counterparty:' || $1, 0))", [tx.companyId]);
}

export async function findCounterparty(tx: CompanyTx, id: string): Promise<CounterpartyRow | null> {
  const rows = await tx.query<CounterpartyRow>(`${SELECT} where c.company_id = $1 and c.id = $2`, [tx.companyId, id]);
  return rows[0] ?? null;
}

// One page of the list: by name in the order of ICU for Bulgarian (the collation app.bg of migration
// 0024: the Cyrillic alphabet, then the Latin one), then by id; after the counterparty `afterId`, the last one of the
// page before. A term (`searchTermsOf`) matches when the name, the name in small Latin letters (app.latin_lower of
// the initial migration), the name in Latin, the ЕИК or the VAT number in small letters contains it, as
// `counterpartyMatches`.
export async function listCounterparties(
  tx: CompanyTx,
  page: { terms: readonly string[]; afterId: string | null; limit: number },
): Promise<CounterpartyRow[]> {
  return tx.query<CounterpartyRow>(
    `${SELECT}
      where c.company_id = $1
        and (cardinality($2::text[]) = 0 or exists (
              select 1 from unnest($2::text[]) as t(term)
               where strpos(lower(c.name collate app.bg), t.term) > 0
                  or strpos(app.latin_lower(c.name), t.term) > 0
                  or strpos(lower(coalesce(c.name_latin, '') collate app.bg), t.term) > 0
                  or strpos(lower(coalesce(c.eik, '')), t.term) > 0
                  or strpos(lower(coalesce(c.vat_number, '')), t.term) > 0))
        and ($3::uuid is null or exists (
              select 1 from app.counterparties p
               where p.company_id = c.company_id and p.id = $3::uuid
                 and (c.name collate app.bg > p.name or (c.name = p.name and c.id > p.id))))
      order by c.name collate app.bg, c.id
      limit $4`,
    [tx.companyId, page.terms, page.afterId, page.limit],
  );
}

// The counterparty of the company, other than `exceptId`, with the ЕИК or the VAT number.
export async function findIdByIdentifier(
  tx: CompanyTx,
  identifier: { eik: string | null; vatNumber: string | null },
  exceptId: string | null,
): Promise<string | null> {
  const rows = await tx.query<{ id: string }>(
    `select id::text as id from app.counterparties
      where company_id = $1 and (eik = $2 or vat_number = $3) and ($4::uuid is null or id <> $4::uuid)
      order by id limit 1`,
    [tx.companyId, identifier.eik, identifier.vatNumber, exceptId],
  );
  return rows[0]?.id ?? null;
}

// A counterparty as a supplier is looked for among them: its name, its three numbers and its country.
export interface CounterpartyOfSupplier {
  readonly id: string;
  readonly name: string;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  readonly registrationNumber: string | null;
  readonly country: string;
}

// The counterparties of the company that carry one of `numbers` (as ЕИК, as VAT number or as registration number), and
// the ones without any number whose name, in small letters and trimmed, is one of `names`.
export async function findForSuppliers(tx: CompanyTx, numbers: readonly string[], names: readonly string[]): Promise<CounterpartyOfSupplier[]> {
  if (numbers.length === 0 && names.length === 0) return [];
  return tx.query<CounterpartyOfSupplier>(
    `select id::text as id, name, eik, vat_number as "vatNumber", registration_number as "registrationNumber", country
       from app.counterparties
      where company_id = $1
        and (eik = any($2::text[]) or vat_number = any($2::text[]) or registration_number = any($2::text[])
             or (eik is null and vat_number is null and registration_number is null and lower(btrim(name)) = any($3::text[])))
      order by id`,
    [tx.companyId, numbers, names],
  );
}

// The fields of a counterparty as stored.
export interface CounterpartyFields {
  readonly name: string;
  readonly nameLatin: string | null;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  readonly idType: CounterpartyIdType;
  readonly registrationNumber: string | null;
  readonly country: string;
  readonly street: string | null;
  readonly streetNumber: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly region: string | null;
  readonly isPerson: boolean;
  readonly relatedPartyFrom: string | null;
  readonly relatedPartyTo: string | null;
}

function values(f: CounterpartyFields): unknown[] {
  return [
    f.name, f.nameLatin, f.eik, f.vatNumber, f.idType, f.registrationNumber, f.country, f.street, f.streetNumber, f.city,
    f.postalCode, f.region, f.isPerson, f.relatedPartyFrom, f.relatedPartyTo,
  ];
}

export async function insertCounterparty(tx: CompanyTx, row: { id: string; at: Date; fields: CounterpartyFields }): Promise<void> {
  await tx.query(
    `insert into app.counterparties (id, created_at, created_by, updated_at, company_id, name, name_latin, eik, vat_number,
       id_type, registration_number, country, street, street_no, city, postal_code, region, is_person,
       related_party_from, related_party_to)
     values ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
    [row.id, row.at, tx.userId, tx.companyId, ...values(row.fields)],
  );
}

// Sets every field when the version is still `version` and raises it by 1; false when it is another one.
export async function updateCounterparty(
  tx: CompanyTx,
  change: { id: string; version: number; at: Date; fields: CounterpartyFields },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.counterparties
        set name = $5, name_latin = $6, eik = $7, vat_number = $8, id_type = $9, registration_number = $10, country = $11,
            street = $12, street_no = $13, city = $14, postal_code = $15, region = $16, is_person = $17,
            related_party_from = $18, related_party_to = $19, version = version + 1, updated_at = $3, updated_by = $4
      where company_id = $1 and id = $2 and version = $20
      returning id::text as id`,
    [tx.companyId, change.id, change.at, tx.userId, ...values(change.fields), change.version],
  );
  return rows.length === 1;
}

// The IBANs of the counterparty become exactly `ibans`: the ones not in it are deleted, the new ones added;
// the ones that stay keep their row.
export async function setIbans(
  tx: CompanyTx,
  counterpartyId: string,
  ibans: readonly { id: string; iban: string }[],
  at: Date,
): Promise<void> {
  await tx.query(
    `delete from app.counterparty_ibans
      where company_id = $1 and counterparty_id = $2 and not (iban = any($3::text[]))`,
    [tx.companyId, counterpartyId, ibans.map((i) => i.iban)],
  );
  for (const i of ibans) {
    await tx.query(
      `insert into app.counterparty_ibans (id, created_at, created_by, company_id, counterparty_id, iban)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (company_id, counterparty_id, iban) do nothing`,
      [i.id, at, tx.userId, tx.companyId, counterpartyId, i.iban],
    );
  }
}

export async function insertViesCheck(
  tx: CompanyTx,
  check: { id: string; counterpartyId: string; vatNumber: string; checkedAt: Date; valid: boolean; returnedName: string | null },
): Promise<void> {
  await tx.query(
    `insert into app.vies_checks (id, created_at, created_by, company_id, counterparty_id, vat_number, checked_at, valid,
       returned_name)
     values ($1, $2, $3, $4, $5, $6, $2, $7, $8)`,
    [check.id, check.checkedAt, tx.userId, tx.companyId, check.counterpartyId, check.vatNumber, check.valid, check.returnedName],
  );
}
