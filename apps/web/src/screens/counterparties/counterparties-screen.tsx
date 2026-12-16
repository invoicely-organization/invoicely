import { useCallback } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { Button } from '../../components/button';
import { DataTable, type DataTableColumn } from '../../components/data-table';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { SearchField } from '../../components/search-field';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { countryName } from '../../helpers/countries';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';
import { companyLine } from '../../fragments/company/company-line';
import { useCounterpartyPages, type Counterparty } from '../../services/counterparties';

const COLUMNS: readonly DataTableColumn<Counterparty>[] = [
  { id: 'name', header: t('counterparties.column.name'), cell: (c) => <span className="font-semibold">{c.name}</span> },
  { id: 'number', header: t('counterparties.column.number'), cell: (c) => <span className="font-mono tabular-nums">{c.vatNumber ?? c.eik ?? ''}</span> },
  { id: 'city', header: t('counterparties.column.city'), cell: (c) => c.city ?? '' },
  { id: 'country', header: t('counterparties.column.country'), cell: (c) => countryName(c.country) },
];

interface CounterpartiesScreenProps {
  readonly companyId: string;
  /** The search, kept in the address (`?q=`), so it survives a reload. */
  readonly q: string;
  readonly onSearch: (q: string) => void;
}

// The list „Контрагенти“ of a company (the sketch of the list) at /c/$companyId/counterparties:
// the counterparties by name, the search by name, ЕИК or VAT number done by the server, and „Добави контрагент“, the
// one main action. A row opens the card. The usual states of a screen; 403 is only "Нямаш достъп до тази фирма".
export function CounterpartiesScreen({ companyId, q, onSearch }: CounterpartiesScreenProps) {
  const navigate = useNavigate();
  const company = useCompany(companyId);
  const list = useCounterpartyPages(companyId, q);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;

  const nextPage = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (isNoAccess(company.error) || isNoAccess(list.error)) return <CompanyNoAccess />;

  const rows = list.data?.pages.flatMap((page) => page.items);
  const nothingFound = rows !== undefined && rows.length === 0;
  // A company without counterparties has nothing to search in (the sketch of the empty list).
  const withSearch = q !== '' || (rows !== undefined && rows.length > 0);

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        title={t('counterparties.title')}
        description={companyLine(company.data)}
        actions={
          <Button asChild>
            <Link to="/c/$companyId/counterparties/new" params={{ companyId }}>
              <Plus aria-hidden="true" />
              {t('counterparties.add')}
            </Link>
          </Button>
        }
      />
      {withSearch && (
        <SearchField
          className="md:self-end"
          label={t('counterparties.search')}
          clearLabel={t('counterparties.clearSearch')}
          defaultValue={q}
          onSearch={(text) => onSearch(text.trim())}
        />
      )}
      {nothingFound && q !== '' ? (
        <PageState kind="empty" title={t('counterparties.noMatch')} />
      ) : (
        <DataTable
          label={t('counterparties.title')}
          columns={COLUMNS}
          rows={rows}
          rowId={(c) => c.id}
          empty={{ title: t('counterparties.empty'), action: null }}
          {...(list.isError ? { error: { onRetry: () => void list.refetch() } } : {})}
          onRowOpen={(c) => void navigate({ to: '/c/$companyId/counterparties/$counterpartyId', params: { companyId, counterpartyId: c.id } })}
          hasMore={hasNextPage}
          onLoadMore={nextPage}
        />
      )}
    </section>
  );
}
