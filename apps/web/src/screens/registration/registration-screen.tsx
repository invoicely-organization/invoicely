import { Link } from '@tanstack/react-router';
import { RegistrationForm } from '../../features/registration';
import { Card, CardContent, CardHeader } from '../../shared/ui/card';
import { registrationScreenTexts } from './texts';

interface RegistrationScreenProps {
  // The address to come back to after the confirmation and the login (INV-85: the link of an invitation).
  readonly redirect?: string | undefined;
}

// INV-80: the registration, opened by "Регистрация" on the login screen or on the page of an invitation (INV-85).
export function RegistrationScreen({ redirect }: RegistrationScreenProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-semibold tracking-tight">{registrationScreenTexts.title}</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <RegistrationForm returnTo={redirect} />
          <Link
            to="/login"
            search={redirect === undefined ? {} : { redirect }}
            className="text-center text-sm text-primary underline-offset-4 hover:underline"
          >
            {registrationScreenTexts.toLogin}
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
