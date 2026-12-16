import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { CompanyNoAccess } from '../../fragments/company/company-no-access';
import { newDraftOf } from '../../fragments/invoices/invoice-values';
import { useInvoiceFormData } from '../../fragments/invoices/use-invoice-form';
import { todaySofia } from '../../helpers/date';
import { t } from '../../i18n/t';
import { createIssuedInvoice } from '../../services/generated';
import { keepSalesDocument } from '../../services/sales-documents';

interface InvoiceNewScreenProps {
  readonly companyId: string;
}

// „Нова фактура“ at /c/$companyId/sales/invoices/new: a draft has its number from the start (ADR-0001), so the page
// makes the draft at once, with today's date and the default bank account of the company, and opens it in its form;
// the address of the draft takes the place of this one. One Idempotency-Key for the page, so „Опитай пак“ makes no
// second draft. 403 is only "Нямаш достъп до тази фирма".
export function InvoiceNewScreen({ companyId }: InvoiceNewScreenProps) {
  const data = useInvoiceFormData(companyId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const key = useRef(crypto.randomUUID());
  // The draft is asked for once: a second run of the effect (a refresh of the accounts, the strict mode) asks nothing.
  const asked = useRef(false);
  const [failed, setFailed] = useState(false);
  const accounts = data.state === 'ready' ? data.bankAccounts : null;

  useEffect(() => {
    if (accounts === null || failed || asked.current) return;
    asked.current = true;
    const account = accounts.find((a) => a.isDefault) ?? accounts[0];
    createIssuedInvoice(companyId, newDraftOf(todaySofia(), account?.id ?? null), { 'Idempotency-Key': key.current })
      .then((draft) => {
        keepSalesDocument(queryClient, companyId, draft);
        return navigate({ to: '/c/$companyId/sales/invoices/$invoiceId/edit', params: { companyId, invoiceId: draft.id }, replace: true });
      })
      .catch(() => {
        asked.current = false;
        setFailed(true);
      });
  }, [companyId, accounts, failed, queryClient, navigate]);

  if (data.state === 'no-access') return <CompanyNoAccess />;

  let body = <PageState kind="loading" />;
  if (data.state === 'error') body = <PageState kind="error" title={t('invoices.loadError')} onRetry={data.retry} />;
  else if (failed) {
    body = (
      <PageState
        kind="error"
        title={t('invoices.loadError')}
        onRetry={() => setFailed(false)}
      />
    );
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
