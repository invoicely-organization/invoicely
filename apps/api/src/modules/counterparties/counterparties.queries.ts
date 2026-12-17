import type { CounterpartyIdType, ViesCheck } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';
import { type CounterpartyOfSupplier, type CounterpartyRow, findCounterparty, findForSuppliers } from './counterparties.repository.js';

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

// The supplier of an expense as it is looked for among the counterparties: as printed in the document.
export interface SupplierKey {
  readonly name: string | null;
  readonly eik: string | null;
  readonly vatNumber: string | null;
}

const present = (value: string | null): value is string => value !== null && value.trim() !== '';
const nameKey = (name: string): string => name.trim().toLowerCase();

// The counterparty a supplier is, with what the document of the supplier is compared to.
export interface SupplierCounterparty {
  readonly id: string;
  readonly name: string;
  readonly vatNumber: string | null;
  readonly registrationNumber: string | null;
  readonly country: string;
}

// For each of `suppliers`, the counterparty of the company it is: the one that carries its ЕИК or its VAT number (a
// company outside the EU keeps its number as a registration number), and for a supplier with neither, the one without
// any number and with its name. Null: the company has no such counterparty. Nothing is written.
export async function forSuppliers(tx: CompanyTx, suppliers: readonly SupplierKey[]): Promise<(SupplierCounterparty | null)[]> {
  const numbers = [...new Set(suppliers.flatMap((s) => [s.eik, s.vatNumber]).filter(present))];
  const unnumbered = suppliers.filter((s) => !present(s.eik) && !present(s.vatNumber));
  const found: readonly CounterpartyOfSupplier[] = await findForSuppliers(tx, numbers, [...new Set(unnumbered.map((s) => s.name).filter(present).map(nameKey))]);
  return suppliers.map((supplier) => {
    const own = [supplier.eik, supplier.vatNumber].filter(present);
    const one =
      own.length > 0
        ? found.find((c) => [c.eik, c.vatNumber, c.registrationNumber].some((number) => number !== null && own.includes(number)))
        : present(supplier.name)
          ? found.find((c) => c.eik === null && c.vatNumber === null && c.registrationNumber === null && nameKey(c.name) === nameKey(supplier.name ?? ''))
          : undefined;
    return one === undefined ? null : { id: one.id, name: one.name, vatNumber: one.vatNumber, registrationNumber: one.registrationNumber, country: one.country };
  });
}
