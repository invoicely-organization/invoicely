import { Link } from '@tanstack/react-router';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

// An address after login that has no screen (INV-217 К7): PageHeader without a link back, the title „Няма такава
// страница“ and the muted line under it, and the one main (orange) action „Към таблото“ under them.
export function NotFoundScreen() {
  return (
    <section className="flex flex-col items-start gap-6">
      <PageHeader title={t('notFound.title')} description={t('notFound.lead')} />
      <Button asChild>
        <Link to="/">{t('notFound.toDashboard')}</Link>
      </Button>
    </section>
  );
}
