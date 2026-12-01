import { PageState } from '../../shared/components';
import { dashboardTexts } from './texts';

// "/": the company list. Until there is a workspace and companies (INV-80, INV-82) it is the empty state of ADR-001
// "13." with no request to the api: the heading and PageState with "Още нямаш фирми" in a card (INV-100 К3).
export function DashboardScreen() {
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-display font-bold tracking-tight">{dashboardTexts.title}</h1>
      <PageState kind="empty" title={dashboardTexts.empty} />
    </section>
  );
}
