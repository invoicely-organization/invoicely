import type { CompanyTx, WorkspaceTx } from '../../common/db/index.js';

// The queries of module companies on its table companies (ADR-011), private to the module. RLS shows a company only to
// a user with an active access to it (ADR-004), and in a CompanyTx only that company.

// The fields of a company a person enters (INV-82, the table of "Какво правим"), as the api names them.
export interface CompanyFields {
  readonly name: string;
  readonly vatNumber: string | null;
  readonly vatRegisteredFrom: string | null;
  readonly street: string | null;
  readonly streetNo: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly region: string | null;
  readonly country: string;
  readonly phone: string | null;
  readonly email: string | null;
  // "Има служители" (INV-86 К6), kept in companies.settings (ADR-003 §3).
  readonly hasEmployees: boolean;
}

export interface CompanyRow extends CompanyFields {
  readonly id: string;
  readonly workspaceId: string;
  readonly eik: string;
  readonly startDate: string;
  readonly registeredOn: string | null;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedById: string;
  readonly updatedByName: string | null;
}

// What a change may set: the fields a person enters and the start date (while the company has no records, INV-83 К7).
export type CompanyChange = Partial<CompanyFields> & { readonly startDate?: string };

// The column of each field that a change may set; "Има служители" is a key of the settings, set below.
const COLUMN_OF: Readonly<Record<Exclude<keyof CompanyChange, 'hasEmployees'>, string>> = {
  name: 'name',
  vatNumber: 'vat_number',
  vatRegisteredFrom: 'vat_registered_from',
  street: 'street',
  streetNo: 'street_no',
  city: 'city',
  postalCode: 'postal_code',
  region: 'region',
  country: 'country',
  phone: 'phone',
  email: 'email',
  startDate: 'start_date',
};

// Dates as text 'YYYY-MM-DD' (ADR-002 §11), never a JavaScript Date.
const COMPANY_COLUMNS = `c.id::text as id, c.workspace_id::text as "workspaceId", c.eik, c.name,
  c.vat_number as "vatNumber", c.vat_registered_from::text as "vatRegisteredFrom", c.street, c.street_no as "streetNo",
  c.city, c.postal_code as "postalCode", c.region, c.country, c.phone, c.email, c.start_date::text as "startDate",
  c.registered_on::text as "registeredOn", (c.settings ->> 'hasEmployees')::boolean as "hasEmployees",
  c.version, c.updated_at as "updatedAt", coalesce(c.updated_by, c.created_by)::text as "updatedById",
  (select u.full_name from app.users u where u.id = coalesce(c.updated_by, c.created_by)) as "updatedByName"`;

// Two creations of one ЕИК in one workspace wait for each other here, until the end of the first transaction.
export async function lockEik(tx: WorkspaceTx, workspaceId: string, eik: string): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.company-eik:' || $1 || ':' || $2, 0))", [
    workspaceId,
    eik,
  ]);
}

export async function findIdByEik(tx: WorkspaceTx, workspaceId: string, eik: string): Promise<string | null> {
  const rows = await tx.query<{ id: string }>(
    'select id::text as id from app.companies where workspace_id = $1 and eik = $2',
    [workspaceId, eik],
  );
  return rows[0]?.id ?? null;
}

export async function insertCompany(
  tx: WorkspaceTx,
  company: CompanyFields & {
    id: string;
    workspaceId: string;
    eik: string;
    startDate: string;
    registeredOn: string | null;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into app.companies (id, workspace_id, eik, name, vat_number, vat_registered_from, street, street_no, city,
       postal_code, region, country, phone, email, start_date, created_at, created_by, updated_at, registered_on, settings)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $16, $18,
             jsonb_build_object('hasEmployees', $19::boolean))`,
    [
      company.id,
      company.workspaceId,
      company.eik,
      company.name,
      company.vatNumber,
      company.vatRegisteredFrom,
      company.street,
      company.streetNo,
      company.city,
      company.postalCode,
      company.region,
      company.country,
      company.phone,
      company.email,
      company.startDate,
      company.at,
      tx.userId,
      company.registeredOn,
      company.hasEmployees,
    ],
  );
}

export async function findCompany(tx: WorkspaceTx | CompanyTx, companyId: string): Promise<CompanyRow | null> {
  const rows = await tx.query<CompanyRow>(`select ${COMPANY_COLUMNS} from app.companies c where c.id = $1`, [companyId]);
  return rows[0] ?? null;
}

// Sets the given fields when the version is still `version` (ADR-003 §1: every change raises the version by 1); false
// when the version is another one.
export async function updateCompany(
  tx: CompanyTx,
  change: { fields: CompanyChange; version: number; at: Date },
): Promise<boolean> {
  const sets: string[] = [];
  const values: unknown[] = [tx.companyId, change.version, change.at, tx.userId];
  for (const [field, column] of Object.entries(COLUMN_OF) as [Exclude<keyof CompanyChange, 'hasEmployees'>, string][]) {
    if (!(field in change.fields)) continue;
    values.push(change.fields[field] ?? null);
    sets.push(`${column} = $${String(values.length)}`);
  }
  if (change.fields.hasEmployees !== undefined) {
    values.push(change.fields.hasEmployees);
    sets.push(`settings = jsonb_set(settings, '{hasEmployees}', to_jsonb($${String(values.length)}::boolean))`);
  }
  const rows = await tx.query<{ id: string }>(
    `update app.companies
        set ${[...sets, 'version = version + 1', 'updated_at = $3', 'updated_by = $4'].join(', ')}
      where id = $1 and version = $2
      returning id::text as id`,
    values,
  );
  return rows.length === 1;
}
