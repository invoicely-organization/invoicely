import { useParams } from '@tanstack/react-router';

// ADR-001 §3: the firm of a screen comes only from the address (/c/$companyId/...); there is no global "current firm".
// Outside a firm (the dashboard, „Кантора“) there is none. For the parts around the screens, as the switcher of the top
// bar (INV-90); a route gives its screen the id itself.
export function useCompanyId(): string | undefined {
  return useParams({ strict: false }).companyId;
}
