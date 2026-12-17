import type { CounterpartyIdType, ViesCheck } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';
import { type CounterpartyByIdentifier, type CounterpartyRow, findByIdentifiers, findCounterparty } from './counterparties.repository.js';

export type { CounterpartyByIdentifier };

// The read-only queries of module counterparties for other modules (ADR-0004): ready objects, not rows of its tables.
// The company is the one of the transaction; a counterparty of another company is not there (RLS and the condition).

// What the snapshot of the recipient on an issued invoice copies (ЗДДС чл. 114,
// ал. 1, т. 7 and 8: the name, the address and the identification number), with the last check in VIES of its current
// VAT number, the evidence for an invoice without VAT within the EU.
export interface CounterpartySnapshot {
  readonly id: string;
  readonly name: string;
  readonly nameLatin: string | null;
  readonly street: string | null;
  readonly streetNumber: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly region: string | null;
  readonly country: string;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  readonly registrationNumber: string | null;
  readonly idType: CounterpartyIdType;
  readonly isPerson: boolean;
  readonly lastViesCheck: ViesCheck | null;
}

// The data of the snapshot of the counterparty `id` of the company; null when the company has none.
export async function getForSnapshot(tx: CompanyTx, id: string): Promise<CounterpartySnapshot | null> {
  const row = await findCounterparty(tx, id);
  if (row === null) return null;
  return {
    id: row.id,
    name: row.name,
    nameLatin: row.nameLatin,
    street: row.street,
    streetNumber: row.streetNumber,
    city: row.city,
    postalCode: row.postalCode,
    region: row.region,
    country: row.country,
    eik: row.eik,
    vatNumber: row.vatNumber,
    registrationNumber: row.registrationNumber,
    idType: row.idType,
    isPerson: row.isPerson,
    lastViesCheck: lastViesCheckOf(row),
  };
}

// The last check in VIES of the current VAT number of a stored counterparty; null when it has none. The card shows it
// without the number (`lastViesCheck` of the contract); the snapshot keeps the number it was for.
export function lastViesCheckOf(row: CounterpartyRow): ViesCheck | null {
  if (row.vatNumber === null || row.viesValid === null || row.viesCheckedAt === null) return null;
  return { valid: row.viesValid, checkedAt: row.viesCheckedAt.toISOString(), vatNumber: row.vatNumber, returnedName: row.viesReturnedName };
}

// Whether the company has the counterparty `id` (a document points to it).
export async function exists(tx: CompanyTx, id: string): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    'select exists (select 1 from app.counterparties where company_id = $1 and id = $2) as found',
    [tx.companyId, id],
  );
  return rows[0]?.found === true;
}

// The counterparties of the company with one of the ЕИК or one of the VAT numbers: the supplier of an expense is looked
// for among them (module documents); nothing is written.
export function byIdentifiers(tx: CompanyTx, eiks: readonly string[], vatNumbers: readonly string[]): Promise<CounterpartyByIdentifier[]> {
  return findByIdentifiers(tx, eiks, vatNumbers);
}
