import { RegistrationForm } from '../../fragments/auth/registration-form';
import { t } from '../../i18n/t';

interface RegistrationScreenProps {
  // The address to come back to after the confirmation and the login (e.g. the link of an invitation).
  readonly redirect?: string | undefined;
}

// The tab „Нов профил“ of the card of the frame before the login (screens/guest-layout), also opened from the page of
// an invitation: the title for a screen reader (the tab shows it) and the form with its one orange button.
export function RegistrationScreen({ redirect }: RegistrationScreenProps) {
  return (
    <>
      <h1 className="sr-only">{t('registrationScreen.title')}</h1>
      <RegistrationForm returnTo={redirect} />
    </>
  );
}
