import { createRoute, useNavigate } from '@tanstack/react-router';
import { AccountingPrototypeScreen, type PrototypeScreen } from '../../screens/accounting-prototype/accounting-prototype-screen';
import { appRoute } from './app';

// PROTOTYPE, throwaway: the four sections of „Счетоводство“ (sector „Контиране и сметкоплан“) inside the real frame
// A+, each with its variants on `?v=`. See screens/accounting-prototype.
function search(s: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['v', 'a']) {
    const v = s[k];
    if ((typeof v === 'string' && v !== '') || typeof v === 'number') out[k] = String(v);
  }
  return out;
}

function make(screen: PrototypeScreen) {
  const route = createRoute({
    getParentRoute: () => appRoute,
    path: `c/$companyId/${screen}`,
    validateSearch: search,
    component: function AccountingPrototypeRoute() {
      const { companyId } = route.useParams();
      const s = route.useSearch();
      const navigate = useNavigate();
      return (
        <AccountingPrototypeScreen
          screen={screen}
          companyId={companyId}
          variant={s['v'] ?? 'A'}
          account={s['a'] ?? null}
          onVariant={(v) => void navigate({ to: '.', search: { v }, replace: true })}
          onGo={(to, params) => void navigate({ to: `/c/$companyId/${to}`, params: { companyId }, search: params })}
        />
      );
    },
  });
  return route;
}

export const postingPrototypeRoute = make('posting');
export const journalPrototypeRoute = make('journal');
export const trialBalancePrototypeRoute = make('trial-balance');
export const accountsPrototypeRoute = make('accounts');
