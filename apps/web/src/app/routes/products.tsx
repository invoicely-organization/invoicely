import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The screen is a separate file, loaded the first time its address is opened (ADR-001 §15: code splitting per route).
const ProductsScreen = lazyRouteComponent(() => import('../../screens/products/products-screen'), 'ProductsScreen');
const productsService = () => import('../../services/products');

interface ProductsSearch {
  readonly q?: string;
}

// The search of the list is in the address (ADR-001 §2; INV-224 К3): "/c/<id>/products?q=лап". Checked by hand, not
// with zod: this file is in the initial load (ADR-001 §15).
function productsSearch(search: Record<string, unknown>): ProductsSearch {
  const q = search['q'];
  return typeof q === 'string' && q !== '' ? { q } : {};
}

// "/c/$companyId/products": the page „Продукти и услуги“ of a company (INV-224). A product has no address of its own:
// it is added and changed in a dialog over the list. The company comes only from the address (ADR-001 §3); the screen
// is created anew for another company (`key`). The next code is asked ahead, so „Добави“ opens with it. The requests
// of the products (services/products.ts) come with the file of the screen, not in the first load (`prefetchWith`).
export const productsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/products',
  validateSearch: productsSearch,
  loaderDeps: ({ search }) => ({ q: search.q ?? '' }),
  loader: ({ params, deps }) => {
    void ProductsScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(productsService, (products) => {
      products.prefetchProducts(params.companyId, deps.q);
      products.prefetchNextProductCode(params.companyId);
    });
  },
  component: function ProductsRoute() {
    const { companyId } = productsRoute.useParams();
    const { q = '' } = productsRoute.useSearch();
    const navigate = useNavigate();
    return (
      <ProductsScreen
        key={companyId}
        companyId={companyId}
        q={q}
        onSearch={(next) => void navigate({ to: '/c/$companyId/products', params: { companyId }, search: next === '' ? {} : { q: next }, replace: true })}
      />
    );
  },
});
