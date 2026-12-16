import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { ListSalesDocumentsKind, ListSalesDocumentsState } from '../../services/generated/model';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The requests of the sales documents come with the file of a screen, not in the first load (`prefetchWith`).
const documentsService = () => import('../../services/sales-documents');

// The screen is a separate file, loaded the first time its address is opened (code splitting per route).
const SalesScreen = lazyRouteComponent(() => import('../../screens/sales/sales-screen'), 'SalesScreen');

// The filters of the contract, from the generated model: this file is in the initial load.
const KINDS = Object.values(ListSalesDocumentsKind);
const STATES = Object.values(ListSalesDocumentsState);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A type, not an interface: the route reads it back as a plain record of the address (see `salesSearch`).
type SalesSearch = {
  readonly q?: string;
  readonly kind?: ListSalesDocumentsKind;
  readonly state?: ListSalesDocumentsState;
  /** The open document: in the panel, or in its form with `edit`. */
  readonly doc?: string;
  /** The form of the open document, on the whole screen. */
  readonly edit?: true;
};

// The filters of the register, the open document and whether its form is open are in the address, so a reload keeps
// them and a link leads to the document: "/c/<id>/sales?state=unpaid&doc=<id>", with "&edit=true" to its form. Checked by hand, not with zod: this file is in the initial load.
// The router hands a route its checked search over the raw one of the address, so a value that did not pass is still
// there under its name: the route reads its search through this function again (`loaderDeps`, the component).
export function salesSearch(search: Record<string, unknown>): SalesSearch {
  const { q, kind, state, doc, edit } = search;
  const kindOf = KINDS.find((value) => value === kind);
  const stateOf = STATES.find((value) => value === state);
  return {
    ...(typeof q === 'string' && q !== '' ? { q } : {}),
    ...(kindOf === undefined ? {} : { kind: kindOf }),
    ...(stateOf === undefined ? {} : { state: stateOf }),
    ...(typeof doc === 'string' && UUID.test(doc) ? { doc, ...(edit === true ? { edit } : {}) } : {}),
  };
}

const filtersOf = (search: SalesSearch) => ({ q: search.q ?? '', kind: search.kind ?? ('' as const), state: search.state ?? ('' as const) });

// "/c/$companyId/sales": the register „Фактури за продажба“ of a company with the open document in its panel, or the
// form of that document in the place of both. Closing the form replaces its address, so Back never opens a form again. The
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
        editing={search.edit === true}
        onOpen={(doc) => go({ ...search, doc, edit: undefined }, false)}
        onEdit={(doc) => go({ ...search, doc, edit: true }, false)}
        onEditClosed={(doc) => go({ ...search, doc, edit: undefined }, true)}
      />
    );
  },
});
