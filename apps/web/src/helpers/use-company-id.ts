import { useParams } from '@tanstack/react-router';

// The firm of a screen comes only from the address (/c/$companyId/...); there is no global "current firm".
// Outside a firm (the start screen of a workspace, „Пространството“) there is none. For the parts around the screens, as the switcher of the top
// bar; a route gives its screen the id itself.
export function useCompanyId(): string | undefined {
  return useParams({ strict: false }).companyId;
}
