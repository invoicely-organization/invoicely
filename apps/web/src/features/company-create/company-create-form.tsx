import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type Company, companyKeys, lookupEik } from '../../entities/company';
import { ApiError, apiFetch, useIntent } from '../../shared/api';
import { DateInput, FormField } from '../../shared/components';
import { todaySofia } from '../../shared/date';
import { Alert, AlertDescription } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { companyCreateTexts as t } from './texts';

const EIK_FORMAT = /^\d{9}(\d{4})?$/;

type TextField = 'name' | 'vatNumber' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email';
type EikState = 'idle' | 'checking' | 'invalid' | 'found' | 'not_found' | 'unavailable';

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

interface CompanyCreateFormProps {
  readonly workspaceId: string;
}

// The form "Добави фирма" (INV-82). The ЕИК is checked by the api (the check digit, then VIES, at most 5 s): the name
// and the VAT number come from VIES, the one-line address of VIES is only a hint above the address fields (К2); without
// data or without an answer the form works by hand (К3, К4). Only ЕИК, name and start date are required (К5).
export function CompanyCreateForm({ workspaceId }: CompanyCreateFormProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [eik, setEik] = useState('');
  const [eikState, setEikState] = useState<EikState>('idle');
  const [viesAddress, setViesAddress] = useState<string | null>(null);
  const [fromVies, setFromVies] = useState<{ name: string | null; vatNumber: string | null }>({ name: null, vatNumber: null });
  const [text, setText] = useState<Record<TextField, string>>({
    name: '', vatNumber: '', street: '', streetNo: '', city: '', postalCode: '', region: '', country: 'BG', phone: '', email: '',
  });
  const [vatRegisteredFrom, setVatRegisteredFrom] = useState<string | null>(null);
  const [startDate, setStartDate] = useState<string | null>(firstOfMonth);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const asked = useRef('');

  const body = {
    eik: eik.trim(),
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

  function setField(field: TextField, value: string): void {
    setText((prev) => ({ ...prev, [field]: value }));
  }

  // The check of the ЕИК: a wrong format at once, the check digit and VIES through the api. A late answer for an ЕИК
  // that is no longer in the field is dropped.
  async function check(value: string): Promise<void> {
    const v = value.trim();
    if (v === asked.current) return;
    asked.current = v;
    setViesAddress(null);
    // A new ЕИК drops what VIES gave for the old one, unless the user changed it since: a VAT number of the old ЕИК
    // would be refused on "Запиши" (BG + ЕИК, the table of "Какво правим").
    const previous = fromVies;
    setText((prev) => ({
      ...prev,
      name: previous.name !== null && prev.name === previous.name ? '' : prev.name,
      vatNumber: previous.vatNumber !== null && prev.vatNumber === previous.vatNumber ? '' : prev.vatNumber,
    }));
    setFromVies({ name: null, vatNumber: null });
    if (v === '') {
      setEikState('idle');
      return;
    }
    if (!EIK_FORMAT.test(v)) {
      setEikState('invalid');
      return;
    }
    setEikState('checking');
    let answer;
    try {
      answer = await lookupEik(v);
    } catch {
      if (asked.current === v) setEikState('unavailable');
      return;
    }
    if (asked.current !== v) return;
    if (!answer.valid) {
      setEikState('invalid');
      return;
    }
    const vies = answer.vies;
    if (vies === null || vies.status !== 'found') {
      setEikState(vies?.status ?? 'unavailable');
      return;
    }
    setEikState('found');
    setViesAddress(vies.address);
    setText((prev) => ({
      ...prev,
      name: vies.name !== null && prev.name === '' ? vies.name : prev.name,
      vatNumber: answer.vatNumber !== null && prev.vatNumber === '' ? answer.vatNumber : prev.vatNumber,
    }));
    setFromVies({ name: vies.name, vatNumber: answer.vatNumber });
  }

  function onEikChange(value: string): void {
    setEik(value);
    setDuplicateId(null);
    if (EIK_FORMAT.test(value.trim())) void check(value);
  }

  async function save(): Promise<void> {
    const missing: Partial<Record<string, string>> = {};
    if (body.eik === '') missing['eik'] = t.required;
    if (body.name === '') missing['name'] = t.required;
    if (body.startDate === null) missing['startDate'] = t.required;
    setErrors(missing);
    setFormError(null);
    setDuplicateId(null);
    if (Object.keys(missing).length > 0 || eikState === 'invalid' || inFlight.current) return;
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
      await navigate({ to: '/c/$companyId', params: { companyId: created.id } });
    } catch (error) {
      // К7: 409 with the company already in the workspace (details.companyId); the code is not in the contract yet.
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
    const hint = field === 'name' && eikState === 'found' && fromVies.name !== null && text.name === fromVies.name ? t.fromVies : undefined;
    return (
      <FormField key={field} name={field} label={t[field]} hint={hint} error={errors[field]}>
        <Input type="text" value={text[field]} onChange={(e) => setField(field, e.target.value)} />
      </FormField>
    );
  }

  const eikError = errors['eik'] ?? (eikState === 'invalid' ? t.invalidEik : undefined);
  const eikHint = { idle: undefined, invalid: undefined, found: undefined, checking: t.checking, not_found: t.viesNoData, unavailable: t.viesDown }[eikState];

  return (
    <form className="flex max-w-xl flex-col gap-4" noValidate onSubmit={onSubmit}>
      <FormField name="eik" label={t.eik} hint={eikHint} error={eikError}>
        <Input
          type="text"
          inputMode="numeric"
          value={eik}
          onChange={(e) => onEikChange(e.target.value)}
          onBlur={() => void check(eik)}
        />
      </FormField>
      {textField('name')}
      {textField('vatNumber')}
      <FormField name="vatRegisteredFrom" label={t.vatRegisteredFrom} error={errors['vatRegisteredFrom']}>
        <DateInput value={vatRegisteredFrom} onChange={setVatRegisteredFrom} />
      </FormField>
      {viesAddress !== null && (
        <div className="flex flex-col gap-1 rounded-lg bg-muted px-3.5 py-3 text-sm">
          <p className="text-muted-foreground">{t.viesAddress}</p>
          <p>{viesAddress}</p>
        </div>
      )}
      {ADDRESS_FIELDS.map(textField)}
      {CONTACT_FIELDS.map(textField)}
      <FormField name="startDate" label={t.startDate} error={errors['startDate']}>
        <DateInput value={startDate} onChange={setStartDate} />
      </FormField>
      {formError !== null && (
        <Alert role="alert">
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
      <div>
        <Button type="submit" disabled={pending || eikState === 'invalid'} aria-busy={pending}>
          {t.save}
        </Button>
      </div>
    </form>
  );
}
