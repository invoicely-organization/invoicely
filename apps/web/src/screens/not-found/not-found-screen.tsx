import { Link } from '@tanstack/react-router';
import { Button } from '../../shared/ui/button';
import { PageHeader } from '../../shared/ui/page-header';
import { notFoundTexts } from './texts';

// An address after login that has no screen (INV-217 К7): PageHeader without a link back, the title „Няма такава
// страница“ and the muted line under it, and the one main (orange) action „Към таблото“ under them.
export function NotFoundScreen() {
  return (
    <section className="flex flex-col items-start gap-6">
      <PageHeader title={notFoundTexts.title} description={notFoundTexts.lead} />
      <Button asChild>
        <Link to="/">{notFoundTexts.toDashboard}</Link>
      </Button>
    </section>
  );
}
