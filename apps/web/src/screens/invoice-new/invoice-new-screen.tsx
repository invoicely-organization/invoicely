import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { CompanyNoAccess } from '../../fragments/company/company-no-access';
import { InvoiceForm } from '../../fragments/invoices/invoice-form';
import { initialNumber } from '../../fragments/invoices/invoice-number';
import { lineTreatmentOf } from '../../fragments/invoices/invoice-party-vat';
import { newInvoiceValues } from '../../fragments/invoices/invoice-values';
import { useInvoiceFormData } from '../../fragments/invoices/use-invoice-form-data';
import { todaySofia } from '../../helpers/date';
import { t } from '../../i18n/t';

interface InvoiceNewScreenProps {
  readonly companyId: string;
}

// The page „Нова фактура“ (INV-219 К2; the approved sketches) at /c/$companyId/sales/invoices/new: a page, not a
// dialog, with the link back to „Продажби“ and one main action, „Издай“. It opens with today's date for the issue and
// the tax event, the euro and the default bank account of the company. 403 is only "Нямаш достъп до тази фирма".
export function InvoiceNewScreen({ companyId }: InvoiceNewScreenProps) {
  const data = useInvoiceFormData(companyId);
  const today = useMemo(() => todaySofia(), []);

  if (data.state === 'no-access') return <CompanyNoAccess />;

  let body;
  if (data.state === 'ready') {
    const account = data.bankAccounts.find((a) => a.isDefault) ?? data.bankAccounts[0];
    body = (
      <Card>
        <CardContent>
          <InvoiceForm
            companyId={companyId}
            initial={newInvoiceValues(today, account?.id ?? null, initialNumber(data.numbering), lineTreatmentOf(data.treatments, 'domestic')?.id ?? '')}
            bankAccounts={data.bankAccounts}
            treatments={data.treatments}
            numbering={data.numbering}
          />
        </CardContent>
      </Card>
    );
  } else if (data.state === 'error') {
    body = <PageState kind="error" title={t('invoices.loadError')} onRetry={data.retry} />;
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
        title={t('invoices.newTitle')}
        description={data.companyName}
      />
      {body}
    </section>
  );
}
