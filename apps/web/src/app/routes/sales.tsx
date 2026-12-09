import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { ListIssuedInvoicesStatus } from '../../services/generated/model';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The requests of the invoices come with the file of a screen, not in the first load (`prefetchWith`).
const invoicesService = () => import('../../services/issued-invoices');
const sequencesService = () => import('../../services/sequences');
const bankAccountsService = () => import('../../services/bank-accounts');

// Each screen is a separate file, loaded the first time its address is opened (ADR-001 §15: code splitting per route).
const SalesScreen = lazyRouteComponent(() => import('../../screens/sales/sales-screen'), 'SalesScreen');
const InvoiceNewScreen = lazyRouteComponent(() => import('../../screens/invoice-new/invoice-new-screen'), 'InvoiceNewScreen');
const InvoiceEditScreen = lazyRouteComponent(() => import('../../screens/invoice-edit/invoice-edit-screen'), 'InvoiceEditScreen');
const InvoiceScreen = lazyRouteComponent(() => import('../../screens/invoice/invoice-screen'), 'InvoiceScreen');

// The statuses of the contract, from the generated model: this file is in the initial load (ADR-001 §15).
const STATUSES = Object.values(ListIssuedInvoicesStatus);
type Status = ListIssuedInvoicesStatus;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface SalesSearch {
  readonly q?: string;
  readonly status?: Status;
  readonly from?: string;
  readonly to?: string;
}

function isStatus(value: unknown): value is Status {
  return STATUSES.some((status) => status === value);
}

// The filters of the list are in the address (ADR-001 §2; INV-219 К7): "/c/<id>/sales?status=issued&from=2026-11-01".
// Checked by hand, not with zod: this file is in the initial load (ADR-001 §15).
function salesSearch(search: Record<string, unknown>): SalesSearch {
  const { q, status, from, to } = search;
  return {
    ...(typeof q === 'string' && q !== '' ? { q } : {}),
    ...(isStatus(status) ? { status } : {}),
    ...(typeof from === 'string' && ISO_DATE.test(from) ? { from } : {}),
    ...(typeof to === 'string' && ISO_DATE.test(to) ? { to } : {}),
  };
}

const filtersOf = (search: SalesSearch) => ({ status: search.status ?? ('' as const), from: search.from ?? '', to: search.to ?? '', q: search.q ?? '' });

// "/c/$companyId/sales": the page „Продажби“ of a company (INV-219). The company comes only from the address (ADR-001
// §3); the screen is created anew for another company (`key`).
export const salesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/sales',
  validateSearch: salesSearch,
  loaderDeps: ({ search }) => filtersOf(search),
  loader: ({ params, deps }) => {
    void SalesScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(invoicesService, (invoices) => invoices.prefetchIssuedInvoices(params.companyId, deps));
  },
  component: function SalesRoute() {
    const { companyId } = salesRoute.useParams();
    const search = salesRoute.useSearch();
    const navigate = useNavigate();
    return (
      <SalesScreen
        key={companyId}
        companyId={companyId}
        filters={filtersOf(search)}
        onFilters={(next) =>
          void navigate({
            to: '/c/$companyId/sales',
            params: { companyId },
            search: {
              ...(next.q === '' ? {} : { q: next.q }),
              ...(next.status === '' ? {} : { status: next.status }),
              ...(next.from === '' ? {} : { from: next.from }),
              ...(next.to === '' ? {} : { to: next.to }),
            },
            replace: true,
          })
        }
      />
    );
  },
});

// What the form of an invoice asks for besides the company: its bank accounts and the next number.
function prefetchForm(companyId: string): void {
  prefetchCompany(companyId);
  prefetchWith(bankAccountsService, (bankAccounts) => bankAccounts.prefetchBankAccounts(companyId));
  prefetchWith(sequencesService, (sequences) => sequences.prefetchSequences(companyId));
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
    prefetchWith(invoicesService, (invoices) => invoices.prefetchIssuedInvoice(params.companyId, params.invoiceId));
  },
  component: function InvoiceEditRoute() {
    const { companyId, invoiceId } = invoiceEditRoute.useParams();
    return <InvoiceEditScreen key={`${companyId}/${invoiceId}`} companyId={companyId} invoiceId={invoiceId} />;
  },
});

// "/c/$companyId/sales/invoices/$invoiceId": an issued invoice.
export const invoiceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/sales/invoices/$invoiceId',
  loader: ({ params }) => {
    void InvoiceScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(invoicesService, (invoices) => invoices.prefetchIssuedInvoice(params.companyId, params.invoiceId));
  },
  component: function InvoiceRoute() {
    const { companyId, invoiceId } = invoiceRoute.useParams();
    return <InvoiceScreen key={`${companyId}/${invoiceId}`} companyId={companyId} invoiceId={invoiceId} />;
  },
});
