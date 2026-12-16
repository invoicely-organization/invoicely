import { useCallback, useMemo } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { INVOICE_CURRENCY } from '@invoicely/shared';
import { Button } from '../../components/button';
import { DataTable, type DataTableColumn } from '../../components/data-table';
import { DateInput } from '../../components/date-input';
import { FilterChip } from '../../components/filter-chip';
import { FormField } from '../../components/form-field';
import { MoneyCell } from '../../components/money-cell';
import { NavPill, NavPills } from '../../components/nav-pills';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { SearchField } from '../../components/search-field';
import { StatusBadge } from '../../components/status-badge';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { invoiceStatusBadge } from '../../fragments/invoices/invoice-values';
import { formatDate } from '../../helpers/date';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';
import { ListIssuedInvoicesStatus } from '../../services/generated/model';
import { companyLine } from '../../fragments/company/company-line';
import {
  useIssuedInvoicePages,
  type IssuedInvoiceFilters,
  type IssuedInvoiceRow,
  type IssuedInvoiceStatus,
  type IssuedInvoiceTotals,
} from '../../services/issued-invoices';

interface SalesScreenProps {
  readonly companyId: string;
  /** The filters, kept in the address, so they survive a reload. */
  readonly filters: IssuedInvoiceFilters;
  readonly onFilters: (filters: IssuedInvoiceFilters) => void;
}

// „Всички“ and then the statuses of the contract.
const STATUSES: readonly (IssuedInvoiceStatus | '')[] = ['', ...Object.values(ListIssuedInvoicesStatus)];

// The page „Продажби“ of a company (the approved sketch) at /c/$companyId/sales: the invoices, the
// drafts first and then by number, with the base, the VAT and the total of each and the row „Общо“ of the issued ones
// from the server (the browser adds nothing up), the filters by status, dates and text, and „Нова фактура“, the one main action. A
// draft opens its form, an issued invoice its page. The usual states of a screen; 403 is only "Нямаш достъп до тази фирма".
export function SalesScreen({ companyId, filters, onFilters }: SalesScreenProps) {
  const navigate = useNavigate();
  const company = useCompany(companyId);
  const list = useIssuedInvoicePages(companyId, filters);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;

  const nextPage = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const columns = useMemo(
    (): readonly DataTableColumn<IssuedInvoiceRow, IssuedInvoiceTotals>[] => [
      { id: 'number', header: t('sales.column.number'), cell: (row) => <span className="font-semibold tabular-nums">{row.number ?? ''}</span> },
      { id: 'date', header: t('sales.column.date'), cell: (row) => <span className="tabular-nums">{formatDate(row.issueDate)}</span> },
      {
        id: 'counterparty',
        header: t('sales.column.counterparty'),
        cell: (row) => (
          <span className="flex flex-col">
            <span className="font-semibold">{row.counterpartyName ?? t('sales.noCounterparty')}</span>{' '}
            {row.counterpartyVatNumber !== null && <span className="text-sm text-muted-foreground">{row.counterpartyVatNumber}</span>}
          </span>
        ),
      },
      {
        id: 'net',
        header: t('sales.column.net'),
        numeric: true,
        cell: (row) => <MoneyCell cents={row.netCents} currency={INVOICE_CURRENCY} columnCurrency={INVOICE_CURRENCY} />,
        total: (totals) => <MoneyCell cents={totals.netCents} currency={INVOICE_CURRENCY} columnCurrency={INVOICE_CURRENCY} />,
      },
      {
        id: 'vat',
        header: t('sales.column.vat'),
        numeric: true,
        cell: (row) => <MoneyCell cents={row.vatCents} currency={INVOICE_CURRENCY} columnCurrency={INVOICE_CURRENCY} />,
        total: (totals) => <MoneyCell cents={totals.vatCents} currency={INVOICE_CURRENCY} columnCurrency={INVOICE_CURRENCY} />,
      },
      {
        id: 'gross',
        header: t('sales.column.gross'),
        numeric: true,
        cell: (row) => <MoneyCell cents={row.grossCents} currency={INVOICE_CURRENCY} columnCurrency={INVOICE_CURRENCY} />,
        total: (totals) => <MoneyCell cents={totals.grossCents} currency={INVOICE_CURRENCY} columnCurrency={INVOICE_CURRENCY} />,
      },
      { id: 'status', header: t('sales.column.status'), cell: (row) => <StatusBadge {...invoiceStatusBadge(row.status)} /> },
    ],
    [],
  );

  if (isNoAccess(company.error) || isNoAccess(list.error)) return <CompanyNoAccess />;

  const rows = list.data?.pages.flatMap((page) => page.items);
  const totals = list.data?.pages[0]?.totals;
  const filtered = filters.status !== '' || filters.from !== '' || filters.to !== '' || filters.q !== '';
  const nothingFound = rows !== undefined && rows.length === 0;
  // A company without invoices has nothing to filter (the sketch of the empty page).
  const withFilters = filtered || (rows !== undefined && rows.length > 0);

  function open(row: IssuedInvoiceRow): void {
    const params = { companyId, invoiceId: row.id };
    void navigate(row.status === 'draft' ? { to: '/c/$companyId/sales/invoices/$invoiceId/edit', params } : { to: '/c/$companyId/sales/invoices/$invoiceId', params });
  }

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        title={t('sales.title')}
        description={companyLine(company.data)}
        actions={
          <Button asChild>
            <Link to="/c/$companyId/sales/invoices/new" params={{ companyId }}>
              <Plus aria-hidden="true" />
              {t('invoices.newTitle')}
            </Link>
          </Button>
        }
      />
      <NavPills label={t('sales.sections')} className="self-start">
        <NavPill asChild current>
          <Link to="/c/$companyId/sales" params={{ companyId }}>
            {t('sales.invoices')}
          </Link>
        </NavPill>
        <NavPill asChild>
          <Link to="/c/$companyId/numbering" params={{ companyId }}>
            {t('invoices.numbering')}
          </Link>
        </NavPill>
      </NavPills>
      {withFilters && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div role="group" aria-label={t('sales.filter.status')} className="flex flex-wrap gap-2">
            {STATUSES.map((status) => (
              <FilterChip key={status} pressed={filters.status === status} onClick={() => onFilters({ ...filters, status })}>
                {t(`sales.filter.${status === '' ? 'all' : status}`)}
              </FilterChip>
            ))}
          </div>
          <FormField name="from" label={t('sales.filter.from')}>
            <DateInput value={filters.from === '' ? null : filters.from} onChange={(from) => onFilters({ ...filters, from: from ?? '' })} />
          </FormField>
          <FormField name="to" label={t('sales.filter.to')}>
            <DateInput value={filters.to === '' ? null : filters.to} onChange={(to) => onFilters({ ...filters, to: to ?? '' })} />
          </FormField>
          <SearchField
            className="md:ml-auto"
            label={t('sales.search')}
            clearLabel={t('sales.clearSearch')}
            defaultValue={filters.q}
            onSearch={(text) => onFilters({ ...filters, q: text.trim() })}
          />
        </div>
      )}
      {nothingFound && filtered ? (
        <PageState kind="empty" title={t('sales.noMatch')} />
      ) : (
        <DataTable
          label={t('sales.invoices')}
          columns={columns}
          rows={rows}
          rowId={(row) => row.id}
          empty={{ title: t('sales.empty'), action: null }}
          {...(list.isError ? { error: { onRetry: () => void list.refetch() } } : {})}
          {...(totals === undefined || totals.count === 0 ? {} : { totals })}
          onRowOpen={open}
          hasMore={hasNextPage}
          onLoadMore={nextPage}
        />
      )}
    </section>
  );
}
