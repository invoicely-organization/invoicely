import { useCallback, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../components/button';
import { DataTable, type DataTableColumn } from '../../components/data-table';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { SearchField } from '../../components/search-field';
import { StatusBadge } from '../../components/status-badge';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { LazyProductModal } from '../../fragments/products/lazy-product-modal';
import { useProductActive } from '../../fragments/products/use-product-active';
import { formatUnitPrice } from '../../helpers/money';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';
import { companyLine } from '../../fragments/company/company-line';
import { useProductPages, type Product } from '../../services/products';

interface ProductsScreenProps {
  readonly companyId: string;
  /** The search, kept in the address (`?q=`), so it survives a reload. */
  readonly q: string;
  readonly onSearch: (q: string) => void;
}

// The page „Продукти и услуги“ of a company (the approved sketch) at
// /c/$companyId/products: the products by code with the kind, the unit and the price of one unit without VAT, the
// search by code or name done by the server, and „Добави“, the one main action. A product has no page of its own:
// „Добави“ and „Промени“ open the dialog over the list, „Спри“ and „Пусни“ act in the row. The usual states of a
// screen; 403 is only "Нямаш достъп до тази фирма".
export function ProductsScreen({ companyId, q, onSearch }: ProductsScreenProps) {
  const company = useCompany(companyId);
  const list = useProductPages(companyId, q);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  const toggleActive = useProductActive(companyId);
  // The dialog: closed, a new product, or the product to change.
  const [editing, setEditing] = useState<Product | 'new' | null>(null);

  const nextPage = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const columns = useMemo(
    (): readonly DataTableColumn<Product>[] => [
      { id: 'code', header: t('products.column.code'), cell: (p) => <span className="text-muted-foreground">{p.code}</span> },
      {
        id: 'name',
        header: t('products.column.name'),
        cell: (p) => (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-semibold">{p.name}</span>
            {!p.isActive && <StatusBadge tone="neutral" label={t('products.stopped')} />}
          </span>
        ),
      },
      { id: 'kind', header: t('products.column.kind'), cell: (p) => t(`products.kindInLine.${p.kind}`) },
      { id: 'unit', header: t('products.column.unit'), cell: (p) => unitShortName(p.unitCode) },
      {
        id: 'price',
        header: t('products.column.price'),
        numeric: true,
        cell: (p) => (p.defaultUnitPrice === null ? '' : <span className="tabular-nums">{formatUnitPrice(p.defaultUnitPrice)}</span>),
      },
      {
        id: 'actions',
        header: t('products.column.actions'),
        headerHidden: true,
        cell: (p) => (
          <span className="flex justify-end gap-4">
            <Button type="button" variant="link" size="inline" onClick={() => setEditing(p)}>
              {t('products.change')}
            </Button>
            <Button type="button" variant="link" size="inline" onClick={() => toggleActive(p)}>
              {t(p.isActive ? 'products.stop' : 'products.start')}
            </Button>
          </span>
        ),
      },
    ],
    [toggleActive],
  );

  if (isNoAccess(company.error) || isNoAccess(list.error)) return <CompanyNoAccess />;

  const rows = list.data?.pages.flatMap((page) => page.items);
  const nothingFound = rows !== undefined && rows.length === 0;
  // A company without products has nothing to search in (the sketch of the empty page).
  const withSearch = q !== '' || (rows !== undefined && rows.length > 0);

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        title={t('products.title')}
        description={companyLine(company.data)}
        actions={
          <Button type="button" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" />
            {t('products.add')}
          </Button>
        }
      />
      {withSearch && (
        <SearchField
          className="md:self-end"
          label={t('products.search')}
          clearLabel={t('products.clearSearch')}
          defaultValue={q}
          onSearch={(text) => onSearch(text.trim())}
        />
      )}
      {nothingFound && q !== '' ? (
        <PageState kind="empty" title={t('products.noMatch')} />
      ) : (
        <DataTable
          label={t('products.title')}
          columns={columns}
          rows={rows}
          rowId={(p) => p.id}
          empty={{ title: t('products.empty'), action: null }}
          {...(list.isError ? { error: { onRetry: () => void list.refetch() } } : {})}
          hasMore={hasNextPage}
          onLoadMore={nextPage}
        />
      )}
      <LazyProductModal
        companyId={companyId}
        product={editing === null || editing === 'new' ? undefined : editing}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />
    </section>
  );
}
