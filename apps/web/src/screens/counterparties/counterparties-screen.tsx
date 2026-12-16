import { useCallback, useMemo } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { DataTable, type DataTableColumn } from '../../components/data-table';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { SearchField } from '../../components/search-field';
import { cn } from '../../components/utils';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';
import { companyLine } from '../../fragments/company/company-line';
import { useCounterpartyPages, useOwed, type Counterparty } from '../../services/counterparties';

// The kind of the counterparty and where it was checked: today only VIES keeps a check, of the current VAT number.
function Checks({ counterparty, className }: { readonly counterparty: Counterparty; readonly className?: string }) {
  return (
    <span className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <Badge variant="outline">{t(`counterparties.typeName.${counterparty.type}`)}</Badge>
      {counterparty.lastViesCheck?.valid === true && <Badge variant="secondary">{t('counterparties.checkedInVies')}</Badge>}
    </span>
  );
}

// The columns: the name with the number and the city under it, the kind with the check, and „дължи“ in euro (nothing
// for a counterparty that owes nothing). On a phone the kind and the check stand under the name.
function columnsOf(owed: ReadonlyMap<string, number> | undefined): readonly DataTableColumn<Counterparty>[] {
  return [
    {
      id: 'name',
      header: t('counterparties.column.name'),
      className: 'whitespace-normal',
      cell: (c) => {
        const line = [c.vatNumber ?? c.eik ?? c.registrationNumber, c.city].filter((part) => part !== null && part !== '').join(' · ');
        return (
          <span className="flex min-w-0 flex-col gap-1">
            <span className="font-semibold wrap-break-word">{c.name}</span>
            {line !== '' && <span className="text-sm text-muted-foreground wrap-break-word">{line}</span>}
            <Checks counterparty={c} className="sm:hidden" />
          </span>
        );
      },
    },
    { id: 'checks', header: t('counterparties.column.checks'), className: 'max-sm:hidden', cell: (c) => <Checks counterparty={c} /> },
    {
      id: 'owed',
      header: t('counterparties.column.owed'),
      numeric: true,
      cell: (c) => {
        const cents = owed?.get(c.id) ?? 0;
        return cents === 0 ? '' : <span className="font-semibold">{formatMoney(cents, 'EUR')}</span>;
      },
    },
  ];
}

interface CounterpartiesScreenProps {
  readonly companyId: string;
  /** The search, kept in the address (`?q=`), so it survives a reload. */
  readonly q: string;
  readonly onSearch: (q: string) => void;
}

// The list „Контрагенти“ of a company (the sketch of the list) at /c/$companyId/counterparties:
// the counterparties by name, each with its kind, where it was checked and what it owes, the search by name, ЕИК or VAT
// number done by the server, and „Добави контрагент“, the one main action. A row opens the card. The usual states of a screen; 403 is only "Нямаш достъп до тази фирма".
export function CounterpartiesScreen({ companyId, q, onSearch }: CounterpartiesScreenProps) {
  const navigate = useNavigate();
  const company = useCompany(companyId);
  const list = useCounterpartyPages(companyId, q);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  const owed = useOwed(companyId);
  const columns = useMemo(() => columnsOf(owed), [owed]);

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
          columns={columns}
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
