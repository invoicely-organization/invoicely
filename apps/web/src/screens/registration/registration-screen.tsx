import { Link } from '@tanstack/react-router';
import { RegistrationForm } from '../../fragments/auth/registration-form';
import { Button } from '../../components/button';
import { Card, CardContent, CardHeader } from '../../components/card';
import { t } from '../../i18n/t';

interface RegistrationScreenProps {
  // The address to come back to after the confirmation and the login (e.g. the link of an invitation).
  readonly redirect?: string | undefined;
}

// The registration, opened by "Създай профил" on the login screen or on the page of an invitation.
// The same card as the login, in the same frame (screens/guest-layout): the title "Създай профил", the
// form with its one orange button and under it "Имам акаунт: към входа".
export function RegistrationScreen({ redirect }: RegistrationScreenProps) {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <h1 className="text-2xl font-extrabold tracking-tight">{t('registrationScreen.title')}</h1>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <RegistrationForm returnTo={redirect} />
        <Button asChild variant="link" className="self-center px-0">
          <Link to="/login" search={redirect === undefined ? {} : { redirect }}>{t('registrationScreen.toLogin')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
