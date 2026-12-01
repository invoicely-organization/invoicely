import { Link } from '@tanstack/react-router';
import { RegistrationForm } from '../../features/registration';
import { Card, CardContent, CardHeader } from '../../shared/ui/card';
import { registrationScreenTexts } from './texts';

// INV-80: the registration without an invitation, opened by "Регистрация" on the login screen.
export function RegistrationScreen() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-semibold tracking-tight">{registrationScreenTexts.title}</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <RegistrationForm />
          <Link to="/login" className="text-center text-sm text-primary underline-offset-4 hover:underline">
            {registrationScreenTexts.toLogin}
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
