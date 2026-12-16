import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createInvitationSchema } from '@invoicely/shared';
import type { CompanyListItem } from '../../services/companies';
import { peopleKeys } from '../../services/people';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { createInvitation } from '../../services/generated';
import type { CreateInvitation201 } from '../../services/generated/model';
import { FormField } from '../../components/form-field';
import { formatDateSofia } from '../../helpers/date';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { FieldMessage } from '../../components/field-message';
import { Input } from '../../components/input';
import { Segmented } from '../../components/segmented';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { toast } from '../../components/toast';
import { t } from '../../i18n/t';

// The choice of the segmented control: „Всички фирми“ or „Избрани фирми“.
type AccessChoice = 'all' | 'some';

interface InviteSheetProps {
  readonly workspaceId: string;
  // The companies of the workspace, for „Избрани фирми“.
  readonly companies: readonly CompanyListItem[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

interface Errors {
  readonly email?: string | undefined;
  readonly companyIds?: string | undefined;
}

// „Покани“ of „Хора и достъп“ (the prototype's InviteSheetA): the email, „Всички фирми“ or „Избрани фирми“ with the
// text of what each gives, and with „Избрани“ a box per company (at least one). The answer is the link with „Копирай
// линка“ and „Важи до“: the one who invites sends it himself, and the link is shown only now, because the database
// keeps only the hash of its token. A double click sends one request, with one Idempotency-Key. The checks are those
// of the contract (createInvitationSchema), the ones the api makes.
export function InviteSheet({ workspaceId, companies, open, onOpenChange }: InviteSheetProps) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [scope, setScope] = useState<AccessChoice>('all');
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [created, setCreated] = useState<CreateInvitation201 | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const body = { email: email.trim(), allCompanies: scope === 'all', companyIds: scope === 'all' ? [] : [...chosen] };
  const intent = useIntent({ workspaceId, ...body });

  function reset(): void {
    setEmail('');
    setScope('all');
    setChosen([]);
    setErrors({});
    setCreated(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (inFlight.current) return;
    const parsed = createInvitationSchema.safeParse(body);
    if (!parsed.success) {
      const issue = (field: keyof Errors) => parsed.error.issues.find((i) => i.path[0] === field)?.message;
      setErrors({ email: issue('email'), companyIds: issue('companyIds') });
      return;
    }
    inFlight.current = true;
    setPending(true);
    setErrors({});
    try {
      const answer = await createInvitation(workspaceId, parsed.data, { 'Idempotency-Key': intent.key });
      setCreated(answer);
      intent.complete();
      void queryClient.invalidateQueries({ queryKey: peopleKeys.invitations(workspaceId) });
    } catch (failure) {
      // A message of the api is Bulgarian and shown as it is, under its field („… вече е член“, „Избери поне една
      // фирма.“); anything else (a network failure) gets ours.
      if (failure instanceof ApiError) {
        const field = (path: string) => failure.fields.find((f) => f.path === path || f.path.startsWith(`${path}.`))?.message;
        const companyIds = field('companyIds');
        setErrors({ email: field('email') ?? (companyIds === undefined ? failure.message : undefined), companyIds });
      } else {
        setErrors({ email: t('peopleInvite.notInvited') });
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function copy(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t('peopleInvite.copied'));
    } catch {
      toast.error(t('peopleInvite.notCopied'));
    }
  }

  function toggle(companyId: string): void {
    setChosen((now) => (now.includes(companyId) ? now.filter((id) => id !== companyId) : [...now, companyId]));
    setErrors((now) => ({ ...now, companyIds: undefined }));
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t('peopleInvite.title')}</SheetTitle>
          <SheetDescription>{t('peopleInvite.lead')}</SheetDescription>
        </SheetHeader>
        {created !== null ? (
          <div role="status" className="flex flex-col gap-3">
            <p className="font-semibold wrap-break-word">{t('peopleInvite.linkFor', { email: created.email })}</p>
            <Input readOnly value={created.link} aria-label={t('peopleInvite.link')} onFocus={(e) => e.target.select()} />
            <p className="text-sm text-muted-foreground">{t('peopleInvite.sendYourself')}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={() => void copy(created.link)}>
                {t('peopleInvite.copyLink')}
              </Button>
              <span className="text-sm text-muted-foreground">
                {t('peopleInvite.validUntil', { date: formatDateSofia(created.expiresAt) })}
              </span>
            </div>
          </div>
        ) : (
          <form className="flex flex-col gap-4" noValidate onSubmit={(e) => void submit(e)}>
            <FormField name="invite-email" label={t('peopleInvite.email')} error={errors.email}>
              <Input
                type="email"
                autoComplete="off"
                placeholder={t('peopleInvite.emailPlaceholder')}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrors((now) => ({ ...now, email: undefined }));
                }}
              />
            </FormField>
            <div className="flex flex-col gap-2">
              <span aria-hidden="true" className="text-sm font-semibold text-muted-foreground">
                {t('peopleInvite.access')}
              </span>
              <Segmented
                wide
                label={t('peopleInvite.access')}
                value={scope}
                onValueChange={(next) => {
                  setScope(next);
                  setErrors((now) => ({ ...now, companyIds: undefined }));
                }}
                options={[
                  { value: 'all', label: t('peopleInvite.allCompanies') },
                  { value: 'some', label: t('peopleInvite.someCompanies') },
                ]}
              />
              <p className="text-sm text-muted-foreground">
                {scope === 'all' ? t('peopleInvite.allExplanation') : t('peopleInvite.someExplanation')}
              </p>
            </div>
            {scope === 'some' && (
              <fieldset className="flex flex-col gap-1" aria-describedby={errors.companyIds === undefined ? undefined : 'invite-companies-error'}>
                <legend className="sr-only">{t('peopleInvite.companies')}</legend>
                <div className="flex flex-col rounded-xl bg-secondary px-3 py-1">
                  {companies.map((c) => (
                    <Checkbox
                      key={c.id}
                      className="min-h-11 w-full wrap-break-word"
                      label={c.name}
                      checked={chosen.includes(c.id)}
                      onChange={() => toggle(c.id)}
                    />
                  ))}
                </div>
                {errors.companyIds !== undefined && <FieldMessage id="invite-companies-error">{errors.companyIds}</FieldMessage>}
              </fieldset>
            )}
            <Button type="submit" aria-disabled={pending} aria-busy={pending}>
              {t('peopleInvite.invite')}
            </Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
