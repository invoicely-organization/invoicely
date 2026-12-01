import { Link } from '@tanstack/react-router';
import { Button } from '../../shared/ui/button';
import { notFoundTexts } from './texts';

// An address after login that has no screen yet (for example a company address before INV-82).
export function NotFoundScreen() {
  return (
    <section className="flex flex-col items-start gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{notFoundTexts.title}</h1>
      <Button asChild variant="link" className="px-0">
        <Link to="/">{notFoundTexts.toCompanies}</Link>
      </Button>
    </section>
  );
}
