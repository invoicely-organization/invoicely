import { Link } from '@tanstack/react-router';
import { RegistrationForm } from '../../features/registration';
import { Button } from '../../shared/ui/button';
import { Card, CardContent, CardHeader } from '../../shared/ui/card';
import { registrationScreenTexts } from './texts';

interface RegistrationScreenProps {
  // The address to come back to after the confirmation and the login (INV-85: the link of an invitation).
  readonly redirect?: string | undefined;
}

// INV-80: the registration, opened by "Създай профил" on the login screen or on the page of an invitation (INV-85).
// INV-211 К10: the same card as the login, in the same frame (screens/guest-layout): the title "Създай профил", the
// form with its one orange button and under it "Имам акаунт: към входа".
export function RegistrationScreen({ redirect }: RegistrationScreenProps) {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <h1 className="text-2xl font-extrabold tracking-tight">{registrationScreenTexts.title}</h1>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <RegistrationForm returnTo={redirect} />
        <Button asChild variant="link" className="self-center px-0">
          <Link to="/login" search={redirect === undefined ? {} : { redirect }}>{registrationScreenTexts.toLogin}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
