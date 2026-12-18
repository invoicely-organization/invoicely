import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { vatRegistrationIssue } from '@invoicely/shared';
import type { Company } from '../../services/companies';
import { companyKeys } from '../../services/companies';
import { ApiError } from '../../helpers/api-error';
import { updateCompany } from '../../services/generated';
import type { UpdateCompanyBody } from '../../services/generated/model';
import { DateInput } from '../../components/date-input';
import { FormField } from '../../components/form-field';
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard';
import type { VersionConflict } from '../../components/version-conflict';
import { VersionConflictDialog } from '../../components/version-conflict-dialog';
import { versionConflictOf } from '../../components/version-conflict';
import { formatDate, formatTimeSofia } from '../../helpers/date';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { Input } from '../../components/input';
import { toast } from '../../components/toast';
import { StartDateField, startDateError } from './start-date-field';
import { t } from '../../i18n/t';

type TextField = 'name' | 'vatNumber' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email';
// The dates of the form: "ДДС регистрация от" and "Дата на старт" (changed while the company has no records).
type DateField = 'vatRegisteredFrom' | 'startDate';
type Field = TextField | DateField;
// The text fields and „Има служители“, a yes or no.
type Values = Record<Field, string> & { hasEmployees: boolean };
// What the PATCH sends: the changed fields and „Има служители“ when it changed. An emptied field is null; a required
// one (the name, the country, the start date) goes empty as it is, and the api answers with its text under the field.
type Changes = Omit<UpdateCompanyBody, 'version'>;

const REQUIRED_FIELDS = ['name', 'country', 'startDate'] as const satisfies readonly Field[];
const OPTIONAL_FIELDS = ['vatNumber', 'vatRegisteredFrom', 'street', 'streetNo', 'city', 'postalCode', 'region', 'phone', 'email'] as const satisfies readonly Field[];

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
    // On by default, also for a company the api sent before the setting was there.
    hasEmployees: c.hasEmployees !== false,
  };
}

// The fields the user changed against the version he opened, as the api takes them (empty is null).
function changes(base: Values, mine: Values): Changes {
  const out: Changes = {};
  const changed = (f: Field): boolean => mine[f].trim() !== base[f].trim();
  for (const f of REQUIRED_FIELDS) {
    if (changed(f)) out[f] = mine[f].trim();
  }
  for (const f of OPTIONAL_FIELDS) {
    if (changed(f)) out[f] = mine[f].trim() === '' ? null : mine[f].trim();
  }
  if (mine.hasEmployees !== base.hasEmployees) out.hasEmployees = mine.hasEmployees;
  return out;
}

// `values` with `changed` put over them (an empty field is '' in the form).
function withChanges(values: Values, changed: Changes): Values {
  const out: Values = { ...values };
  for (const f of FIELDS) {
    const v = changed[f];
    if (v !== undefined) out[f] = v ?? '';
  }
  if (changed.hasEmployees !== undefined) out.hasEmployees = changed.hasEmployees;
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
    hasEmployees: c['hasEmployees'] !== false,
    version: conflict.version,
    updatedAt: conflict.updatedAt,
    updatedBy: conflict.updatedBy,
  };
}

const yesNo = (on: boolean): string => t(on ? 'companyEdit.yes' : 'companyEdit.no');

// A value in the text of the conflict dialog: a date as "31.10.2026".
function shown(field: Field, value: string): string {
  return field === 'vatRegisteredFrom' || field === 'startDate' ? formatDate(value) : value;
}

interface CompanyEditFormProps {
  readonly company: Company;
}

// The data of the company on its card, with "Запиши". Only the fields the user changed go with the version he
// opened: a change of a colleague meanwhile gives 409 and the dialog of the version conflict; nothing is
// written over it without the user's choice.
export function CompanyEditForm({ company }: CompanyEditFormProps) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState<Company>(company);
  const [values, setValues] = useState<Values>(() => valuesOf(company));
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Company | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  function set(field: Field, value: string): void {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  function setHasEmployees(value: boolean): void {
    setValues((prev) => ({ ...prev, hasEmployees: value }));
  }

  async function save(from: Company): Promise<void> {
    const changed = changes(valuesOf(from), values);
    if (inFlight.current) return;
    // The VAT number and „ДДС регистрация от“ go together, as the api checks; a company kept with one of them is asked
    // the other at its next save.
    const registration = vatRegistrationIssue(values);
    if (registration !== null) {
      setErrors({ [registration.path]: registration.message });
      return;
    }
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
    const next = withChanges(valuesOf(conflict), changes(valuesOf(base), values));
    setBase(conflict);
    setValues(next);
    void (async () => {
      const changed = changes(valuesOf(conflict), next);
      if (Object.keys(changed).length === 0) return setConflict(null);
      await saveValues(conflict, changed);
    })();
  }

  async function saveValues(from: Company, changed: Changes): Promise<void> {
    inFlight.current = true;
    setPending(true);
    setErrors({});
    setFormError(null);
    try {
      const next = await updateCompany(company.id, { ...changed, version: from.version });
      setConflict(null);
      setBase(next);
      setValues(valuesOf(next));
      // The toast at the bottom; the user stays on the card.
      toast(t('companyEdit.saved'));
      queryClient.setQueryData(companyKeys.company(next.id), next);
      void queryClient.invalidateQueries({ queryKey: companyKeys.listAll(next.workspaceId) });
      // What the api answers for the company depends on its data: the VAT of the lines by its VAT registration, what
      // remains before „Издай“ by its address. All of it is asked again, not only the card.
      void queryClient.invalidateQueries({ queryKey: companyKeys.everything(next.id) });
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
        setFormError(error instanceof Error ? error.message : t('companyEdit.saveFailed'));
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

  // The limits of a start date the user changed. A text that is not a date is said by the field itself
  // (DateInput) and reaches the form as an empty value.
  const startIssue =
    values.startDate === base.startDate || values.startDate === ''
      ? undefined
      : startDateError(values.startDate, base.registeredOn);
  const startBlocked = values.startDate === '' || startIssue !== undefined;

  const mineAgainstTheirs =
    conflict === null
      ? []
      : FIELDS.filter((f) => {
          const theirs = valuesOf(conflict)[f];
          return values[f] !== valuesOf(base)[f] && theirs !== valuesOf(base)[f] && theirs !== values[f];
        });
  // „Има служители“ changed by both, to different values.
  const employeesAgainstTheirs =
    conflict !== null &&
    values.hasEmployees !== valuesOf(base).hasEmployees &&
    valuesOf(conflict).hasEmployees !== valuesOf(base).hasEmployees &&
    valuesOf(conflict).hasEmployees !== values.hasEmployees;

  return (
    <form className="flex max-w-xl flex-col gap-4" noValidate onSubmit={onSubmit}>
      {TEXT_FIELDS.slice(0, 2).map((f) => (
        <FormField key={f} name={f} label={t(`companyEdit.${f}`)} error={errors[f]}>
          <Input type="text" value={values[f]} onChange={(e) => set(f, e.target.value)} />
        </FormField>
      ))}
      <FormField
        name="vatRegisteredFrom"
        label={t('companyEdit.vatRegisteredFrom')}
        hint={values.vatNumber.trim() !== '' && errors['vatRegisteredFrom'] === undefined ? t('company.vatRegisteredFromHint') : undefined}
        error={errors['vatRegisteredFrom']}
      >
        <DateInput
          value={values.vatRegisteredFrom === '' ? null : values.vatRegisteredFrom}
          onChange={(v) => set('vatRegisteredFrom', v ?? '')}
        />
      </FormField>
      {TEXT_FIELDS.slice(2).map((f) => (
        <FormField key={f} name={f} label={t(`companyEdit.${f}`)} error={errors[f]}>
          <Input type="text" value={values[f]} onChange={(e) => set(f, e.target.value)} />
        </FormField>
      ))}
      <StartDateField
        value={values.startDate}
        locked={base.startDateLocked}
        error={startIssue ?? errors['startDate']}
        onChange={(v) => set('startDate', v)}
      />
      <Checkbox
        label={t('companyEdit.hasEmployees')}
        name="hasEmployees"
        checked={values.hasEmployees}
        onChange={(e) => setHasEmployees(e.target.checked)}
      />
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending || startBlocked} aria-busy={pending}>
          {t('companyEdit.save')}
        </Button>
      </div>
      <VersionConflictDialog
        open={conflict !== null}
        title={t('companyEdit.conflictTitle')}
        description={conflict === null ? '' : t('companyEdit.conflict', { who: conflict.updatedBy.fullName, time: formatTimeSofia(conflict.updatedAt) })}
        pending={pending}
        onKeepMine={keepMine}
        onDropMine={dropMine}
      >
        {conflict !== null &&
          mineAgainstTheirs.map((f) => (
            <p key={f} className="text-sm">
              {t('companyEdit.conflictField', { label: t(`companyEdit.${f}`), theirs: shown(f, valuesOf(conflict)[f]), mine: shown(f, values[f]) })}
            </p>
          ))}
        {conflict !== null && employeesAgainstTheirs && (
          <p className="text-sm">{t('companyEdit.conflictField', { label: t('companyEdit.hasEmployees'), theirs: yesNo(conflict.hasEmployees), mine: yesNo(values.hasEmployees) })}</p>
        )}
      </VersionConflictDialog>
      {/* A change not saved asks before the card is left (another firm from the switcher, a link). */}
      <UnsavedChangesGuard dirty={Object.keys(changes(valuesOf(base), values)).length > 0} />
    </form>
  );
}
