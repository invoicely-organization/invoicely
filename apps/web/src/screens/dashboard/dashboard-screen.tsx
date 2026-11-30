import { dashboardTexts } from './texts';

// "/": the company list. Until there is a workspace and companies (INV-80, INV-82) it is the empty state of ADR-001
// "13." with no request to the api.
export function DashboardScreen() {
  return (
    <section className="dashboard">
      <h1>{dashboardTexts.title}</h1>
      <p className="empty-state">{dashboardTexts.empty}</p>
    </section>
  );
}
