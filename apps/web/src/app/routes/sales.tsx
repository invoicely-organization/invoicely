import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { ListSalesDocumentsKind, ListSalesDocumentsState } from '../../services/generated/model';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The requests of the sales documents come with the file of a screen, not in the first load (`prefetchWith`).
const documentsService = () => import('../../services/sales-documents');
const bankAccountsService = () => import('../../services/bank-accounts');

// Each screen is a separate file, loaded the first time its address is opened (code splitting per route).
const SalesScreen = lazyRouteComponent(() => import('../../screens/sales/sales-screen'), 'SalesScreen');
const InvoiceNewScreen = lazyRouteComponent(() => import('../../screens/invoice-new/invoice-new-screen'), 'InvoiceNewScreen');
const InvoiceEditScreen = lazyRouteComponent(() => import('../../screens/invoice-edit/invoice-edit-screen'), 'InvoiceEditScreen');

// The filters of the contract, from the generated model: this file is in the initial load.
const KINDS = Object.values(ListSalesDocumentsKind);
const STATES = Object.values(ListSalesDocumentsState);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A type, not an interface: the route reads it back as a plain record of the address (see `salesSearch`).
type SalesSearch = {
  readonly q?: string;
  readonly kind?: ListSalesDocumentsKind;
  readonly state?: ListSalesDocumentsState;
  /** The document open in the panel. */
  readonly doc?: string;
};

// The filters of the register and the open document are in the address, so a reload keeps them and a link leads to
// the document: "/c/<id>/sales?state=unpaid&doc=<id>". Checked by hand, not with zod: this file is in the initial load.
// The router hands a route its checked search over the raw one of the address, so a value that did not pass is still
// there under its name: the route reads its search through this function again (`loaderDeps`, the component).
function salesSearch(search: Record<string, unknown>): SalesSearch {
  const { q, kind, state, doc } = search;
  const kindOf = KINDS.find((value) => value === kind);
  const stateOf = STATES.find((value) => value === state);
  return {
    ...(typeof q === 'string' && q !== '' ? { q } : {}),
    ...(kindOf === undefined ? {} : { kind: kindOf }),
    ...(stateOf === undefined ? {} : { state: stateOf }),
    ...(typeof doc === 'string' && UUID.test(doc) ? { doc } : {}),
  };
}

const filtersOf = (search: SalesSearch) => ({ q: search.q ?? '', kind: search.kind ?? ('' as const), state: search.state ?? ('' as const) });

// "/c/$companyId/sales": the register „Фактури за продажба“ of a company with the open document in its panel. The
// company comes only from the address (everything of a company is under /c/$companyId); the screen is created anew for
// another company (`key`).
export const salesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/sales',
  validateSearch: salesSearch,
  loaderDeps: ({ search }) => {
    const checked = salesSearch(search);
    return { ...filtersOf(checked), doc: checked.doc };
  },
  loader: ({ params, deps: { doc, ...filters } }) => {
    void SalesScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(documentsService, (documents) => {
      documents.prefetchSalesRegister(params.companyId, filters);
      if (doc !== undefined) documents.prefetchSalesDocument(params.companyId, doc);
    });
  },
  component: function SalesRoute() {
    const { companyId } = salesRoute.useParams();
    const search = salesSearch(salesRoute.useSearch());
    const navigate = useNavigate();
    // The search of the address from what the screen holds: an empty filter and no open document leave nothing in it.
    const go = (next: Record<string, unknown>, replace: boolean) => void navigate({ to: '/c/$companyId/sales', params: { companyId }, search: salesSearch(next), replace });
    return (
      <SalesScreen
        key={companyId}
        companyId={companyId}
        filters={filtersOf(search)}
        onFilters={(filters) => go({ ...filters, doc: search.doc }, true)}
        documentId={search.doc ?? null}
        onOpen={(doc) => go({ ...search, doc }, false)}
      />
    );
  },
});

// What the form of an invoice asks for besides the company: its bank accounts.
function prefetchForm(companyId: string): void {
  prefetchCompany(companyId);
  prefetchWith(bankAccountsService, (bankAccounts) => bankAccounts.prefetchBankAccounts(companyId));
}

// "/c/$companyId/sales/invoices/new": the page „Нова фактура“.
export const invoiceNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/sales/invoices/new',
  loader: ({ params }) => {
    void InvoiceNewScreen.preload?.();
    prefetchForm(params.companyId);
  },
  component: function InvoiceNewRoute() {
    const { companyId } = invoiceNewRoute.useParams();
    return <InvoiceNewScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/sales/invoices/$invoiceId/edit": a draft in the form of „Нова фактура“, created anew for another
// draft (`key`), so nothing typed for one stays in the other.
export const invoiceEditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/sales/invoices/$invoiceId/edit',
  loader: ({ params }) => {
    void InvoiceEditScreen.preload?.();
    prefetchForm(params.companyId);
    prefetchWith(documentsService, (documents) => documents.prefetchSalesDocument(params.companyId, params.invoiceId));
  },
  component: function InvoiceEditRoute() {
    const { companyId, invoiceId } = invoiceEditRoute.useParams();
    return <InvoiceEditScreen key={`${companyId}/${invoiceId}`} companyId={companyId} invoiceId={invoiceId} />;
  },
});
