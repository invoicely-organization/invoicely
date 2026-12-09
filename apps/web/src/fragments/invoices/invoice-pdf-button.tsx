import { Download } from 'lucide-react';
import { Button } from '../../components/button';
import { t } from '../../i18n/t';
import { useIssuedInvoicePdf } from '../../services/issued-invoices';

interface InvoicePdfButtonProps {
  readonly companyId: string;
  readonly invoiceId: string;
}

// „Свали PDF“ of an issued invoice (INV-219 К6): the PDF is made after the issuing, so the button says „PDF се
// подготвя“ until it is there (asked again every 2 seconds), then it is the link to the file. A read that failed is
// asked again with the button.
export function InvoicePdfButton({ companyId, invoiceId }: InvoicePdfButtonProps) {
  const pdf = useIssuedInvoicePdf(companyId, invoiceId);
  if (pdf.isError && pdf.data === undefined) {
    return (
      <Button type="button" variant="outline" className="w-full" onClick={() => void pdf.refetch()}>
        {t('invoices.pdfRetry')}
      </Button>
    );
  }
  if (pdf.data?.status !== 'ready') {
    return (
      <Button type="button" className="w-full" disabled aria-busy>
        {t('invoices.pdfPending')}
      </Button>
    );
  }
  return (
    <Button asChild className="w-full">
      <a href={pdf.data.url} download>
        <Download aria-hidden="true" />
        {t('invoices.downloadPdf')}
      </a>
    </Button>
  );
}
