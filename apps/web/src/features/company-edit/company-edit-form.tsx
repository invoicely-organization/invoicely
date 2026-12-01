import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { checkStartDate } from '@invoicely/shared';
import { type Company, companyKeys } from '../../entities/company';
import { periodKeys } from '../../entities/period';
import { ApiError, apiFetch } from '../../shared/api';
import { DateInput, FormField, type VersionConflict, VersionConflictDialog, versionConflictOf } from '../../shared/components';
import { formatDate, formatTimeSofia, todaySofia } from '../../shared/date';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { StartDateField, startDateError } from './start-date-field';
import { companyEditTexts as t } from './texts';

type TextField = 'name' | 'vatNumber' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email';
// The dates of the form: "ДДС регистрация от" and "Дата на старт" (INV-83 К7: changed while the company has no records).
type DateField = 'vatRegisteredFrom' | 'startDate';
type Field = TextField | DateField;
type Values = Record<Field, string>;

const TEXT_FIELDS: readonly TextField[] = ['name', 'vatNumber', 'street', 'streetNo', 'city', 'postalCode', 'region', 'country', 'phone', 'email'];
const FIELDS: readonly Field[] = [...TEXT_FIELDS, 'vatRegisteredFrom', 'startDate'];

function valuesOf(c: Company): Values {
  return {
    name: c.name,
    vatNumber: c.vatNumber ?? '',
    vatRegisteredFrom: c.vatRegisteredFrom ?? '',
    street: c.street ?? '',
    streetNo: c.streetNo ?? '',
    city: c.city ?? '',
    postalCode: c.postalCode ?? '',
    region: c.region ?? '',
    country: c.country,
    phone: c.phone ?? '',
    email: c.email ?? '',
    startDate: c.startDate,
  };
}

// The fields the user changed against the version he opened, as the api takes them (empty is null).
function changes(base: Values, mine: Values): Partial<Record<Field, string | null>> {
  const out: Partial<Record<Field, string | null>> = {};
  for (const f of FIELDS) {
    if (mine[f].trim() !== base[f].trim()) out[f] = mine[f].trim() === '' ? null : mine[f].trim();
  }
  return out;
}

// The company in details.current of a 409 VERSION_CONFLICT. The api checks every answer by its schema, so the shape is
// the one of Company when the fields are there.
function currentOf(conflict: VersionConflict): Company {
  const c = conflict.current;
  const text = (k: string): string | null => (typeof c[k] === 'string' ? c[k] : null);
  return {
    id: text('id') ?? '',
    workspaceId: text('workspaceId') ?? '',
    eik: text('eik') ?? '',
    name: text('name') ?? '',
    vatNumber: text('vatNumber'),
    vatRegisteredFrom: text('vatRegisteredFrom'),
    street: text('street'),
    streetNo: text('streetNo'),
    city: text('city'),
    postalCode: text('postalCode'),
    region: text('region'),
    country: text('country') ?? 'BG',
    phone: text('phone'),
    email: text('email'),
    startDate: text('startDate') ?? '',
    registeredOn: text('registeredOn'),
    startDateLocked: c['startDateLocked'] === true,
    version: conflict.version,
    role: text('role'),
    updatedAt: conflict.updatedAt,
    updatedBy: conflict.updatedBy,
  };
}

// A value in the text of the conflict dialog: a date as "31.10.2026".
function shown(field: Field, value: string): string {
  return field === 'vatRegisteredFrom' || field === 'startDate' ? formatDate(value) : value;
}

interface CompanyEditFormProps {
  readonly company: Company;
}

// The data of the company on its card, with "Запиши" (К9). Only the fields the user changed go with the version he
// opened (ADR-002 §8): a change of a colleague meanwhile gives 409 and the dialog of ADR-001 §11 (К10); nothing is
// written over it without the user's choice.
export function CompanyEditForm({ company }: CompanyEditFormProps) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState<Company>(company);
  const [values, setValues] = useState<Values>(() => valuesOf(company));
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [conflict, setConflict] = useState<Company | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  function set(field: Field, value: string): void {
    setSaved(false);
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  async function save(from: Company): Promise<void> {
    const changed = changes(valuesOf(from), values);
    if (inFlight.current) return;
    if (Object.keys(changed).length === 0) {
      setConflict(null);
      return;
    }
    await saveValues(from, changed);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save(base);
  }

  // "Запиши моите промени върху новата версия": my changes against the version I opened, on the new version.
  function keepMine(): void {
    if (conflict === null) return;
    const mine = changes(valuesOf(base), values);
    const next = { ...valuesOf(conflict), ...Object.fromEntries(Object.entries(mine).map(([k, v]) => [k, v ?? ''])) };
    setBase(conflict);
    setValues(next);
    void (async () => {
      const changed = changes(valuesOf(conflict), next);
      if (Object.keys(changed).length === 0) return setConflict(null);
      await saveValues(conflict, changed);
    })();
  }

  async function saveValues(from: Company, changed: Partial<Record<Field, string | null>>): Promise<void> {
    inFlight.current = true;
    setPending(true);
    setErrors({});
    setFormError(null);
    try {
      const next = await apiFetch<Company>(`/api/v1/companies/${encodeURIComponent(company.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...changed, version: from.version }),
      });
      setConflict(null);
      setBase(next);
      setValues(valuesOf(next));
      setSaved(true);
      queryClient.setQueryData(companyKeys.company(next.id), next);
      void queryClient.invalidateQueries({ queryKey: companyKeys.dashboardAll(next.workspaceId) });
      // A new start date makes the months and the fiscal year again (INV-83 К7).
      if ('startDate' in changed) void queryClient.invalidateQueries({ queryKey: periodKeys.list(next.id) });
    } catch (error) {
      const theirs = versionConflictOf(error);
      if (theirs !== null) {
        setConflict(currentOf(theirs));
      } else if (error instanceof ApiError && error.fields.length > 0) {
        setErrors(Object.fromEntries(error.fields.map((f) => [f.path, f.message])));
        // An error of a field that is not on the card is still said.
        const other = error.fields.find((f) => !(FIELDS as readonly string[]).includes(f.path));
        if (other !== undefined) setFormError(other.message);
      } else {
        setFormError(error instanceof Error ? error.message : t.saveFailed);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  // "Отхвърли моите промени": the new version as it is.
  function dropMine(): void {
    if (conflict === null) return;
    setBase(conflict);
    setValues(valuesOf(conflict));
    queryClient.setQueryData(companyKeys.company(conflict.id), conflict);
    setConflict(null);
  }

  // The limits of a start date the user changed, the same check as the api's (INV-83 К9; packages/shared). A text that
  // is not a date is said by the field itself (DateInput) and reaches the form as an empty value.
  const startIssue =
    values.startDate === base.startDate || values.startDate === ''
      ? undefined
      : startDateError(
          checkStartDate({ startDate: values.startDate, registeredOn: base.registeredOn, today: todaySofia() }),
          base.registeredOn === null ? null : formatDate(base.registeredOn),
        );
  const startBlocked = values.startDate === '' || startIssue !== undefined;

  const mineAgainstTheirs =
    conflict === null
      ? []
      : FIELDS.filter((f) => {
          const theirs = valuesOf(conflict)[f];
          return values[f] !== valuesOf(base)[f] && theirs !== valuesOf(base)[f] && theirs !== values[f];
        });

  return (
    <form className="flex max-w-xl flex-col gap-4" noValidate onSubmit={onSubmit}>
      {TEXT_FIELDS.slice(0, 2).map((f) => (
        <FormField key={f} name={f} label={t[f]} error={errors[f]}>
          <Input type="text" value={values[f]} onChange={(e) => set(f, e.target.value)} />
        </FormField>
      ))}
      <FormField name="vatRegisteredFrom" label={t.vatRegisteredFrom} error={errors['vatRegisteredFrom']}>
        <DateInput
          value={values.vatRegisteredFrom === '' ? null : values.vatRegisteredFrom}
          onChange={(v) => set('vatRegisteredFrom', v ?? '')}
        />
      </FormField>
      {TEXT_FIELDS.slice(2).map((f) => (
        <FormField key={f} name={f} label={t[f]} error={errors[f]}>
          <Input type="text" value={values[f]} onChange={(e) => set(f, e.target.value)} />
        </FormField>
      ))}
      <StartDateField
        value={values.startDate}
        locked={base.startDateLocked}
        error={startIssue ?? errors['startDate']}
        onChange={(v) => set('startDate', v)}
      />
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-muted-foreground">
          {t.saved}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending || startBlocked} aria-busy={pending}>
          {t.save}
        </Button>
      </div>
      <VersionConflictDialog
        open={conflict !== null}
        title={t.conflictTitle}
        description={conflict === null ? '' : t.conflict(conflict.updatedBy.fullName, formatTimeSofia(conflict.updatedAt))}
        pending={pending}
        onKeepMine={keepMine}
        onDropMine={dropMine}
      >
        {conflict !== null &&
          mineAgainstTheirs.map((f) => (
            <p key={f} className="text-sm">
              {t.conflictField(t[f], shown(f, valuesOf(conflict)[f]), shown(f, values[f]))}
            </p>
          ))}
      </VersionConflictDialog>
    </form>
  );
}
