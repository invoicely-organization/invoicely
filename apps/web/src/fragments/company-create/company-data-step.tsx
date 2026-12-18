import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { vatRegistrationIssue } from '@invoicely/shared';
import { companyKeys } from '../../services/companies';
import { workspaceKeys } from '../../services/workspaces';
import type { StartDateIssues } from '../company/company-start';
import { startDateIssues } from '../company/company-start';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { createCompany } from '../../services/generated';
import { applyApiErrors } from '../../components/apply-api-errors';
import { DateInput } from '../../components/date-input';
import { FormErrorSummary } from '../../components/form-error-summary';
import { FormField } from '../../components/form-field';
import { todaySofia } from '../../helpers/date';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { Input } from '../../components/input';
import { toast } from '../../components/toast';
import type { EikFound } from '../../services/companies';
import { FoundInVies } from './found-in-vies';
import { t } from '../../i18n/t';

type TextField = 'name' | 'vatNumber' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email';
type DateField = 'vatRegisteredFrom' | 'startDate' | 'registeredOn';
// The dates of the start of the company: their limits are checked while they are typed.
type StartField = 'startDate' | 'registeredOn';
// „Има служители“: on by default.
type CompanyData = Record<TextField, string> & Record<DateField, string | null> & { hasEmployees: boolean };

const ADDRESS_FIELDS: readonly TextField[] = ['street', 'streetNo', 'city', 'postalCode', 'region', 'country'];
const CONTACT_FIELDS: readonly TextField[] = ['phone', 'email'];

// "По подразбиране 1-во число на текущия месец" по софийско време (the table).
function firstOfMonth(): string {
  return `${todaySofia().slice(0, 8)}01`;
}

function emptyToNull(value: string): string | null {
  const v = value.trim();
  return v === '' ? null : v;
}

// Only the name and the start date are required.
function required(value: string | null): true | string {
  return (value ?? '').trim() !== '' || t('companyCreate.required');
}

// The body of POST /companies, from the values of the form.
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
    // Required by the form before the save; an empty one is refused by the api too.
    startDate: v.startDate ?? '',
    registeredOn: v.registeredOn,
    hasEmployees: v.hasEmployees,
  };
}

/** The save refused because the ЕИК is already in the workspace: the company that has it. */
interface Duplicate {
  readonly companyId: string;
}

interface CompanyDataStepProps {
  readonly workspaceId: string;
  readonly found: EikFound;
  readonly onOtherEik: () => void;
}

// The step "Данни" of "Добави фирма": what VIES gave for the ЕИК with the link "Друг ЕИК", the other
// fields and "Запиши". The name and the VAT number come filled from VIES; the address of VIES is shown, and
// the address by parts is typed by hand. As in every form: each error under its field, the
// first wrong field focused, the summary at the top with the errors without a field; the duplicate, which needs a link
// to the company, is at the top too. The save is the POST with one Idempotency-Key per intent; after it come
// the toast "{име} е добавена." and the card of the new company. Under "Дата на старт" is "Регистрирана на".
export function CompanyDataStep({ workspaceId, found, onOtherEik }: CompanyDataStepProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const viesName = found.vies.status === 'found' ? found.vies.name : null;
  const form = useForm<CompanyData>({
    defaultValues: {
      name: viesName ?? '',
      vatNumber: found.vies.status === 'found' ? (found.vatNumber ?? '') : '',
      vatRegisteredFrom: null,
      street: '', streetNo: '', city: '', postalCode: '', region: '', country: 'BG', phone: '', email: '',
      startDate: firstOfMonth(),
      registeredOn: null,
      hasEmployees: true,
    },
  });
  const { control, formState, getValues, handleSubmit, register, watch } = form;
  const values = watch();
  const intent = useIntent(bodyOf(found.eik, values));
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);
  // The limits of the start date and "Регистрирана на" not after it, said under the field while they are
  // typed, with "Запиши" not active; a text that is not a date is said by DateInput itself and stops "Запиши" too. An
  // empty start date is "Задължително поле" on "Запиши", so it does not stop the button.
  const [wrongText, setWrongText] = useState<Partial<Record<StartField, boolean>>>({});
  const startIssues: StartDateIssues = values.startDate === null ? {} : startDateIssues(values.startDate, values.registeredOn);
  const startBlocked =
    startIssues.startDate !== undefined ||
    startIssues.registeredOn !== undefined ||
    wrongText.startDate === true ||
    wrongText.registeredOn === true;
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const formElement = useRef<HTMLFormElement>(null);
  const duplicateBox = useRef<HTMLDivElement>(null);

  // After "Намери" the focus is on the first empty field.
  useEffect(() => {
    const fields = formElement.current?.querySelectorAll<HTMLInputElement>('input:not(:disabled)') ?? [];
    [...fields].find((field) => field.value === '')?.focus();
  }, []);

  // The duplicate is at the top of the form; it takes the focus, so the page goes up to it from "Запиши".
  useEffect(() => {
    if (duplicate !== null) duplicateBox.current?.focus();
  }, [duplicate]);

  const save = handleSubmit(async (data) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setDuplicate(null);
    try {
      const created = await createCompany(workspaceId, bodyOf(found.eik, data), { 'Idempotency-Key': intent.key });
      intent.complete();
      queryClient.setQueryData(companyKeys.company(created.id), created);
      void queryClient.invalidateQueries({ queryKey: companyKeys.listAll(workspaceId) });
      // The count of the companies of the workspace in the switcher comes from GET /me.
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.me });
      toast(t('companyCreate.added', { name: created.name }));
      await navigate({ to: '/c/$companyId', params: { companyId: created.id } });
    } catch (error) {
      // 409 with the company already in the workspace (details.companyId); the code is not in the contract yet.
      const existing = error instanceof ApiError && error.status === 409 ? error.details['companyId'] : undefined;
      if (typeof existing === 'string') {
        setDuplicate({ companyId: existing });
      } else if (error instanceof ApiError && error.fields.length > 0) {
        applyApiErrors(form, error.fields);
      } else {
        form.setError('root.save', { type: 'api', message: error instanceof Error ? error.message : t('companyCreate.saveFailed') });
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  });

  // A start date against its limits is not sent, whatever submits the form ("нищо не се записва").
  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    if (startBlocked) {
      event.preventDefault();
      return;
    }
    void save(event);
  }

  // The VAT number and „ДДС регистрация от“ go together (vatRegistrationIssue of packages/shared, as the api checks).
  function registration(field: 'vatNumber' | 'vatRegisteredFrom') {
    return (): true | string => {
      const issue = vatRegistrationIssue({ vatNumber: getValues('vatNumber'), vatRegisteredFrom: getValues('vatRegisteredFrom') });
      return issue?.path === field ? issue.message : true;
    };
  }

  function textField(field: TextField) {
    const hint = field === 'name' && viesName !== null && values.name === viesName ? t('companyCreate.fromVies') : undefined;
    const rules = field === 'name' ? { validate: required } : field === 'vatNumber' ? { validate: registration('vatNumber') } : undefined;
    return (
      <FormField key={field} name={field} label={t(`companyCreate.${field}`)} hint={hint} error={formState.errors[field]?.message}>
        <Input type="text" {...register(field, rules)} />
      </FormField>
    );
  }

  function dateField(field: DateField) {
    const rules = field === 'startDate' ? { validate: required } : field === 'vatRegisteredFrom' ? { validate: registration('vatRegisteredFrom') } : {};
    const live = field === 'vatRegisteredFrom' ? undefined : startIssues[field];
    const onTextValidity =
      field === 'vatRegisteredFrom' ? undefined : (valid: boolean) => setWrongText((prev) => ({ ...prev, [field]: !valid }));
    return (
      <Controller
        control={control}
        name={field}
        rules={rules}
        render={({ field: props, fieldState }) => (
          <FormField
            name={field}
            label={t(`companyCreate.${field}`)}
            hint={
              field === 'registeredOn'
                ? t('companyCreate.registeredOnHint')
                : field === 'vatRegisteredFrom' && values.vatNumber.trim() !== '' && fieldState.error === undefined
                  ? t('company.vatRegisteredFromHint')
                  : undefined
            }
            // While DateInput says "Невалидна дата" under the field, it is the one message there.
            error={field !== 'vatRegisteredFrom' && wrongText[field] === true ? undefined : (live ?? fieldState.error?.message)}
          >
            <DateInput {...props} onTextValidity={onTextValidity} />
          </FormField>
        )}
      />
    );
  }

  return (
    <form ref={formElement} className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      <FormErrorSummary errors={formState.errors} />
      {duplicate !== null && (
        <Alert ref={duplicateBox} tabIndex={-1} variant="destructive" className="outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{t('companyCreate.duplicate')}</p>
            <Link
              to="/c/$companyId"
              params={{ companyId: duplicate.companyId }}
              className="font-medium underline underline-offset-4 hover:no-underline"
            >
              {t('companyCreate.openExisting')}
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <FormField name="eik" label={t('companyCreate.eik')}>
        <Input type="text" value={found.eik} disabled readOnly />
      </FormField>
      <FoundInVies vies={found.vies} />
      <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={onOtherEik}>
        {t('companyCreate.otherEik')}
      </Button>
      {textField('name')}
      {textField('vatNumber')}
      {dateField('vatRegisteredFrom')}
      {ADDRESS_FIELDS.map(textField)}
      {CONTACT_FIELDS.map(textField)}
      {dateField('startDate')}
      {dateField('registeredOn')}
      <Checkbox label={t('companyCreate.hasEmployees')} {...register('hasEmployees')} />
      <Button type="submit" size="lg" disabled={pending || startBlocked} aria-busy={pending}>
        {t('companyCreate.save')}
      </Button>
    </form>
  );
}
