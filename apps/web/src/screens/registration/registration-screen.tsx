import { Link } from '@tanstack/react-router';
import { RegistrationForm } from '../../features/registration';
import { Button } from '../../shared/ui/button';
import { Card, CardContent, CardHeader } from '../../shared/ui/card';
import { registrationScreenTexts } from './texts';

// INV-80: the registration without an invitation, opened by "Регистрация" on the login screen.
export function RegistrationScreen() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-extrabold tracking-tight">{registrationScreenTexts.title}</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <RegistrationForm />
          <Button asChild variant="link" size="sm" className="self-center px-0">
            <Link to="/login">{registrationScreenTexts.toLogin}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
