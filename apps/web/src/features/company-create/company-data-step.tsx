import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { type Company, companyKeys } from '../../entities/company';
import { ApiError, apiFetch, useIntent } from '../../shared/api';
import { applyApiErrors, companyNavItems, companyNavPath, DateInput, FormErrorSummary, FormField } from '../../shared/components';
import { todaySofia } from '../../shared/date';
import { Alert, AlertDescription } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { toast } from '../../shared/ui/sonner';
import type { EikFound } from './eik-step';
import { FoundInVies } from './found-in-vies';
import { companyCreateTexts as t } from './texts';

type TextField = 'name' | 'vatNumber' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email';
type DateField = 'vatRegisteredFrom' | 'startDate';
type CompanyData = Record<TextField, string> & Record<DateField, string | null>;

const ADDRESS_FIELDS: readonly TextField[] = ['street', 'streetNo', 'city', 'postalCode', 'region', 'country'];
const CONTACT_FIELDS: readonly TextField[] = ['phone', 'email'];

// "По подразбиране 1-во число на текущия месец" (INV-82, the table).
function firstOfMonth(): string {
  return `${todaySofia().slice(0, 8)}01`;
}

function emptyToNull(value: string): string | null {
  const v = value.trim();
  return v === '' ? null : v;
}

// Only the name and the start date are required (INV-82 К5, INV-210 К8).
function required(value: string | null): true | string {
  return (value ?? '').trim() !== '' || t.required;
}

// The body of the POST of INV-82, from the values of the form.
function bodyOf(eik: string, v: CompanyData) {
  return {
    eik,
    name: v.name.trim(),
    vatNumber: emptyToNull(v.vatNumber),
    vatRegisteredFrom: v.vatRegisteredFrom,
    street: emptyToNull(v.street),
    streetNo: emptyToNull(v.streetNo),
    city: emptyToNull(v.city),
    postalCode: emptyToNull(v.postalCode),
    region: emptyToNull(v.region),
    country: v.country.trim() === '' ? 'BG' : v.country.trim().toUpperCase(),
    phone: emptyToNull(v.phone),
    email: emptyToNull(v.email),
    startDate: v.startDate,
  };
}

// Where the user lands after the save (INV-210 К7): "Документи" of the company when that point of its menu is on
// (company-nav-items.ts), else the card of the company, as before.
function afterSavePath(companyId: string): string {
  const documents = companyNavItems.find((item) => item.id === 'documents');
  return documents?.enabled === true ? companyNavPath(documents, companyId) : `/c/${encodeURIComponent(companyId)}`;
}

/** A save refused without a field: the ЕИК already in the workspace (with a link to that company) or no answer. */
interface SaveError {
  readonly message: string;
  readonly duplicateId: string | null;
}

interface CompanyDataStepProps {
  readonly workspaceId: string;
  readonly found: EikFound;
  readonly onOtherEik: () => void;
}

// The step "Данни" of "Добави фирма" (INV-210 К3–К8): what VIES gave for the ЕИК with the link "Друг ЕИК", the other
// fields of INV-82 and "Запиши". The name and the VAT number come filled from VIES; the address of VIES is shown, and
// the address by parts is typed by hand. The form organisms of INV-111 (ADR-001 §11): each error under its field, the
// first wrong field focused, the summary at the top, and an error without a field at the top too. The save is the POST
// of INV-82 with one Idempotency-Key per intent; after it comes the toast "{име} е добавена." over the next screen (К6,
// К14).
export function CompanyDataStep({ workspaceId, found, onOtherEik }: CompanyDataStepProps) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const viesName = found.vies.status === 'found' ? found.vies.name : null;
  const form = useForm<CompanyData>({
    defaultValues: {
      name: viesName ?? '',
      vatNumber: found.vies.status === 'found' ? (found.vatNumber ?? '') : '',
      vatRegisteredFrom: null,
      street: '', streetNo: '', city: '', postalCode: '', region: '', country: 'BG', phone: '', email: '',
      startDate: firstOfMonth(),
    },
  });
  const { control, formState, handleSubmit, register, watch } = form;
  const values = watch();
  const intent = useIntent(bodyOf(found.eik, values));
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const formElement = useRef<HTMLFormElement>(null);
  const saveErrorBox = useRef<HTMLDivElement>(null);

  // After "Намери" the focus is on the first empty field (К11).
  useEffect(() => {
    const fields = formElement.current?.querySelectorAll<HTMLInputElement>('input:not(:disabled)') ?? [];
    [...fields].find((field) => field.value === '')?.focus();
  }, []);

  // The error without a field is at the top of the form; it takes the focus, so the page goes up to it from "Запиши".
  useEffect(() => {
    if (saveError !== null) saveErrorBox.current?.focus();
  }, [saveError]);

  const save = handleSubmit(async (data) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setSaveError(null);
    try {
      const created = await apiFetch<Company>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/companies`, {
        method: 'POST',
        headers: { 'Idempotency-Key': intent.key },
        body: JSON.stringify(bodyOf(found.eik, data)),
      });
      intent.complete();
      queryClient.setQueryData(companyKeys.company(created.id), created);
      void queryClient.invalidateQueries({ queryKey: companyKeys.dashboardAll(workspaceId) });
      toast(t.added(created.name));
      router.history.push(afterSavePath(created.id));
    } catch (error) {
      // 409 with the company already in the workspace (details.companyId); the code is not in the contract yet.
      const existing = error instanceof ApiError && error.status === 409 ? error.details['companyId'] : undefined;
      if (typeof existing === 'string') {
        setSaveError({ message: t.duplicate, duplicateId: existing });
      } else if (error instanceof ApiError && error.fields.length > 0) {
        applyApiErrors(form, error.fields);
      } else {
        setSaveError({ message: error instanceof Error ? error.message : t.saveFailed, duplicateId: null });
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  });

  function textField(field: TextField) {
    const hint = field === 'name' && viesName !== null && values.name === viesName ? t.fromVies : undefined;
    const rules = field === 'name' ? { validate: required } : undefined;
    return (
      <FormField key={field} name={field} label={t[field]} hint={hint} error={formState.errors[field]?.message}>
        <Input type="text" {...register(field, rules)} />
      </FormField>
    );
  }

  function dateField(field: DateField) {
    const rules = field === 'startDate' ? { validate: required } : {};
    return (
      <Controller
        control={control}
        name={field}
        rules={rules}
        render={({ field: props, fieldState }) => (
          <FormField name={field} label={t[field]} error={fieldState.error?.message}>
            <DateInput {...props} />
          </FormField>
        )}
      />
    );
  }

  return (
    <form ref={formElement} className="flex flex-col gap-4" noValidate onSubmit={(event) => void save(event)}>
      <FormErrorSummary errors={formState.errors} />
      {saveError !== null && (
        <Alert ref={saveErrorBox} tabIndex={-1} variant="destructive" className="outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{saveError.message}</p>
            {saveError.duplicateId !== null && (
              <Link
                to="/c/$companyId"
                params={{ companyId: saveError.duplicateId }}
                className="font-medium underline underline-offset-4 hover:no-underline"
              >
                {t.openExisting}
              </Link>
            )}
          </AlertDescription>
        </Alert>
      )}
      <FormField name="eik" label={t.eik}>
        <Input type="text" value={found.eik} disabled readOnly />
      </FormField>
      <FoundInVies vies={found.vies} />
      <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={onOtherEik}>
        {t.otherEik}
      </Button>
      {textField('name')}
      {textField('vatNumber')}
      {dateField('vatRegisteredFrom')}
      {ADDRESS_FIELDS.map(textField)}
      {CONTACT_FIELDS.map(textField)}
      {dateField('startDate')}
      <Button type="submit" size="lg" disabled={pending} aria-busy={pending}>
        {t.save}
      </Button>
    </form>
  );
}
