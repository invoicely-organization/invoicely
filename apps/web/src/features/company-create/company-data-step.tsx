import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { type Company, companyKeys } from '../../entities/company';
import { ApiError, apiFetch, useIntent } from '../../shared/api';
import { companyNavItems, companyNavPath, DateInput, FormField } from '../../shared/components';
import { todaySofia } from '../../shared/date';
import { Alert, AlertDescription } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { toast } from '../../shared/ui/sonner';
import type { EikFound } from './eik-step';
import { FoundInVies } from './found-in-vies';
import { companyCreateTexts as t } from './texts';

type TextField = 'name' | 'vatNumber' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email';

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

// Where the user lands after the save (INV-210 К7): "Документи" of the company when that point of its menu is on
// (company-nav-items.ts), else the card of the company, as before.
function afterSavePath(companyId: string): string {
  const documents = companyNavItems.find((item) => item.id === 'documents');
  return documents?.enabled === true ? companyNavPath(documents, companyId) : `/c/${encodeURIComponent(companyId)}`;
}

interface CompanyDataStepProps {
  readonly workspaceId: string;
  readonly found: EikFound;
  readonly onOtherEik: () => void;
}

// The step "Данни" of "Добави фирма" (INV-210 К3–К8): what VIES gave for the ЕИК with the link "Друг ЕИК", the other
// fields of INV-82 and "Запиши". The name and the VAT number come filled from VIES; the address of VIES is shown, and
// the address by parts is typed by hand. Only the name and the start date are required. The save is the POST of INV-82
// with one Idempotency-Key per intent; after it comes the toast "{име} е добавена." over the next screen (К6, К14).
export function CompanyDataStep({ workspaceId, found, onOtherEik }: CompanyDataStepProps) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const viesName = found.vies.status === 'found' ? found.vies.name : null;
  const [text, setText] = useState<Record<TextField, string>>({
    name: viesName ?? '',
    vatNumber: found.vies.status === 'found' ? (found.vatNumber ?? '') : '',
    street: '', streetNo: '', city: '', postalCode: '', region: '', country: 'BG', phone: '', email: '',
  });
  const [vatRegisteredFrom, setVatRegisteredFrom] = useState<string | null>(null);
  const [startDate, setStartDate] = useState<string | null>(firstOfMonth);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  // After "Намери" the focus is on the first empty field (К11).
  useEffect(() => {
    const fields = form.current?.querySelectorAll<HTMLInputElement>('input:not(:disabled)') ?? [];
    [...fields].find((field) => field.value === '')?.focus();
  }, []);

  const body = {
    eik: found.eik,
    name: text.name.trim(),
    vatNumber: emptyToNull(text.vatNumber),
    vatRegisteredFrom,
    street: emptyToNull(text.street),
    streetNo: emptyToNull(text.streetNo),
    city: emptyToNull(text.city),
    postalCode: emptyToNull(text.postalCode),
    region: emptyToNull(text.region),
    country: text.country.trim() === '' ? 'BG' : text.country.trim().toUpperCase(),
    phone: emptyToNull(text.phone),
    email: emptyToNull(text.email),
    startDate,
  };
  const intent = useIntent(body);

  async function save(): Promise<void> {
    const missing: Partial<Record<string, string>> = {};
    if (body.name === '') missing['name'] = t.required;
    if (body.startDate === null) missing['startDate'] = t.required;
    setErrors(missing);
    setFormError(null);
    setDuplicateId(null);
    if (Object.keys(missing).length > 0 || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      const created = await apiFetch<Company>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/companies`, {
        method: 'POST',
        headers: { 'Idempotency-Key': intent.key },
        body: JSON.stringify(body),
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
        setDuplicateId(existing);
        setFormError(t.duplicate);
      } else if (error instanceof ApiError && error.fields.length > 0) {
        setErrors(Object.fromEntries(error.fields.map((f) => [f.path, f.message])));
      } else {
        setFormError(error instanceof Error ? error.message : t.saveFailed);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save();
  }

  function textField(field: TextField) {
    const hint = field === 'name' && viesName !== null && text.name === viesName ? t.fromVies : undefined;
    return (
      <FormField key={field} name={field} label={t[field]} hint={hint} error={errors[field]}>
        <Input type="text" value={text[field]} onChange={(e) => setText((prev) => ({ ...prev, [field]: e.target.value }))} />
      </FormField>
    );
  }

  return (
    <form ref={form} className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      <FormField name="eik" label={t.eik} error={errors['eik']}>
        <Input type="text" value={found.eik} disabled readOnly />
      </FormField>
      <FoundInVies vies={found.vies} />
      <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={onOtherEik}>
        {t.otherEik}
      </Button>
      {textField('name')}
      {textField('vatNumber')}
      <FormField name="vatRegisteredFrom" label={t.vatRegisteredFrom} error={errors['vatRegisteredFrom']}>
        <DateInput value={vatRegisteredFrom} onChange={setVatRegisteredFrom} />
      </FormField>
      {ADDRESS_FIELDS.map(textField)}
      {CONTACT_FIELDS.map(textField)}
      <FormField name="startDate" label={t.startDate} error={errors['startDate']}>
        <DateInput value={startDate} onChange={setStartDate} />
      </FormField>
      {formError !== null && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col gap-2">
            <p>{formError}</p>
            {duplicateId !== null && (
              <Link to="/c/$companyId" params={{ companyId: duplicateId }} className="font-medium underline">
                {t.openExisting}
              </Link>
            )}
          </AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="lg" disabled={pending} aria-busy={pending}>
        {t.save}
      </Button>
    </form>
  );
}
