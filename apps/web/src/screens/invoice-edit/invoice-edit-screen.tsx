import { Link, Navigate } from '@tanstack/react-router';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { StatusBadge } from '../../components/status-badge';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { InvoiceForm } from '../../fragments/invoices/invoice-form';
import { invoiceStatusBadge } from '../../fragments/invoices/invoice-status';
import { lineTreatmentOf } from '../../fragments/invoices/invoice-party-vat';
import { valuesOfInvoice } from '../../fragments/invoices/invoice-values';
import { useInvoiceFormData } from '../../fragments/invoices/use-invoice-form-data';
import { t } from '../../i18n/t';
import { useIssuedInvoice } from '../../services/issued-invoices';
import { useProductsById } from '../../services/products';

interface InvoiceEditScreenProps {
  readonly companyId: string;
  readonly invoiceId: string;
}

// A draft of an invoice (INV-219 К4) at /c/$companyId/sales/invoices/$invoiceId/edit: the form of „Нова фактура“ with
// what was saved, the badge „чернова“ and no number. An invoice already issued is not changed (К5): its address here
// leads to the invoice itself.
export function InvoiceEditScreen({ companyId, invoiceId }: InvoiceEditScreenProps) {
  const invoice = useIssuedInvoice(companyId, invoiceId);
  const data = useInvoiceFormData(companyId, invoice.data?.issueDate);
  const productIds = invoice.data?.lines.flatMap((line) => (line.productId === null ? [] : [line.productId])) ?? [];
  const products = useProductsById(companyId, productIds);

  if (data.state === 'no-access' || isNoAccess(invoice.error) || isNoAccess(products.error)) return <CompanyNoAccess />;
  if (invoice.data !== undefined && invoice.data.status !== 'draft') {
    return <Navigate to="/c/$companyId/sales/invoices/$invoiceId" params={{ companyId, invoiceId }} replace />;
  }

  let body;
  if (data.state === 'ready' && invoice.data !== undefined && products.data !== undefined) {
    body = (
      <Card>
        <CardContent>
          <InvoiceForm
            companyId={companyId}
            invoice={invoice.data}
            initial={valuesOfInvoice(invoice.data, products.data, lineTreatmentOf(data.treatments, 'domestic')?.id ?? '')}
            bankAccounts={data.bankAccounts}
            treatments={data.treatments}
            numbering={data.numbering}
          />
        </CardContent>
      </Card>
    );
  } else if (data.state === 'error' || invoice.isError || products.isError) {
    body = (
      <PageState
        kind="error"
        title={t('invoices.loadError')}
        onRetry={() => {
          if (data.state === 'error') data.retry();
          if (invoice.isError) void invoice.refetch();
          if (products.isError) void products.refetch();
        }}
      />
    );
  } else {
    body = <PageState kind="loading" />;
  }

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        back={
          <Link to="/c/$companyId/sales" params={{ companyId }}>
            {t('sales.title')}
          </Link>
        }
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {t('invoices.draftTitle')}
            <StatusBadge {...invoiceStatusBadge('draft')} />
          </span>
        }
        description={data.companyName}
      />
      {body}
    </section>
  );
}
