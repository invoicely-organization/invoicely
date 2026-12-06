import { Badge } from '../../shared/ui/badge';
import type { DashboardState } from './company-queries';
import { companyTexts } from './texts';

// The state of a company (INV-88; ADR-001 §8: "Цветът никога не е сам: винаги е с надписа"): its word, and its chip:
// red „спешно“, yellow „има работа“, green „наред“, as the chips of „Какво остава“ on „Табло“ (A1-tablo.png).
const VARIANT = { red: 'destructive', yellow: 'warning', green: 'success' } as const satisfies Record<DashboardState, string>;

export function companyStateLabel(state: DashboardState): string {
  return companyTexts.states[state];
}

export function CompanyStateBadge({ state }: { readonly state: DashboardState }) {
  return <Badge variant={VARIANT[state]}>{companyStateLabel(state)}</Badge>;
}
