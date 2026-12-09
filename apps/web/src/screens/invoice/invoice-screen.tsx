import { Link, Navigate } from '@tanstack/react-router';
import { Card, CardContent } from '../../components/card';
import { KeyValue, KeyValueList } from '../../components/key-value-list';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { StatusBadge } from '../../components/status-badge';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { InvoiceDocument } from '../../fragments/invoices/invoice-document';
import { InvoicePdfButton } from '../../fragments/invoices/invoice-pdf-button';
import { invoiceStatusBadge } from '../../fragments/invoices/invoice-status';
import { vatRowLabel } from '../../fragments/invoices/invoice-totals';
import { formatDate, formatDateSofia, formatTimeSofia } from '../../helpers/date';
import { groupedIban } from '../../helpers/iban';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';
import { useIssuedInvoice, type IssuedInvoice } from '../../services/issued-invoices';

interface InvoiceScreenProps {
  readonly companyId: string;
  readonly invoiceId: string;
}

// An issued invoice (INV-219 К5, К6; the approved sketch) at /c/$companyId/sales/invoices/$invoiceId: the document on
// the left, on the right the sum, what it is, and „Свали PDF“, the one main action. Nothing is changed here: no field
// and no button for it. A draft opened by this address leads to its form. 403 is only "Нямаш достъп до тази фирма".
export function InvoiceScreen({ companyId, invoiceId }: InvoiceScreenProps) {
  const company = useCompany(companyId);
  const invoice = useIssuedInvoice(companyId, invoiceId);

  if (isNoAccess(company.error) || isNoAccess(invoice.error)) return <CompanyNoAccess />;
  if (invoice.data?.status === 'draft') {
    return <Navigate to="/c/$companyId/sales/invoices/$invoiceId/edit" params={{ companyId, invoiceId }} replace />;
  }

  const back = (
    <Link to="/c/$companyId/sales" params={{ companyId }}>
      {t('sales.title')}
    </Link>
  );

  if (invoice.data === undefined) {
    return (
      <section className="flex flex-col gap-stack">
        <PageHeader back={back} title={t('invoices.title')} description={company.data?.name} />
        {invoice.isError ? <PageState kind="error" title={t('invoices.loadError')} onRetry={() => void invoice.refetch()} /> : <PageState kind="loading" />}
      </section>
    );
  }

  const issued = invoice.data;
  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        back={back}
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {t('invoices.numberTitle', { number: issued.number ?? '' })}
            <StatusBadge {...invoiceStatusBadge(issued.status)} />
          </span>
        }
        description={company.data?.name}
      />
      <div className="grid gap-stack wide:grid-cols-3 wide:items-start">
        <Card className="wide:col-span-2">
          <CardContent>
            <InvoiceDocument invoice={issued} />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-5">
            <p className="text-display font-bold tracking-tight tabular-nums">{formatMoney(issued.totals.grossCents, issued.currency)}</p>
            <InvoiceFacts invoice={issued} />
            <InvoicePdfButton companyId={companyId} invoiceId={invoiceId} />
            {issued.issuedAt !== null && (
              <p className="text-sm text-muted-foreground">
                {t('invoices.issuedBy', { date: formatDateSofia(issued.issuedAt), time: formatTimeSofia(issued.issuedAt), name: issued.issuedBy?.name ?? '' })}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

// The rows under the sum (the prototype's D2): what the document is and of when, who it is for, the base with the VAT
// by rate, and where it is paid.
function InvoiceFacts({ invoice }: { readonly invoice: IssuedInvoice }) {
  const { issuer, totals, counterparty, currency } = invoice;
  const client = [counterparty?.name, counterparty?.eik == null ? null : t('invoices.party.eik', { eik: counterparty.eik })].filter(Boolean);
  const sums = [
    formatMoney(totals.netCents, currency),
    ...invoice.vatBreakdown.map((row) => t('invoices.facts.vatRow', { label: vatRowLabel(row), sum: formatMoney(row.vatCents, currency) })),
  ];
  return (
    <KeyValueList>
      <KeyValue label={t('invoices.facts.document')}>
        {t('invoices.facts.documentValue', { number: invoice.number ?? '', date: formatDate(invoice.issueDate) })}
      </KeyValue>
      <KeyValue label={t('invoices.facts.client')}>{client.join(t('invoices.partSeparator'))}</KeyValue>
      <KeyValue label={t('invoices.facts.netAndVat')}>{sums.join(t('invoices.facts.plus'))}</KeyValue>
      <KeyValue label={t('invoices.facts.payment')}>
        {issuer.iban === null ? null : t('invoices.accountLine', { iban: groupedIban(issuer.iban), bank: issuer.bankName ?? '' })}
      </KeyValue>
    </KeyValueList>
  );
}
