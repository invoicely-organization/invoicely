import { Link } from '@tanstack/react-router';
import { RegistrationForm } from '../../features/registration';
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
          <Link to="/login" className="self-center rounded-xs text-sm font-medium underline decoration-border decoration-2 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
            {registrationScreenTexts.toLogin}
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
