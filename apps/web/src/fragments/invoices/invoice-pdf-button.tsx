import { Download } from 'lucide-react';
import { Button } from '../../components/button';
import { t } from '../../i18n/t';
import { useIssuedInvoicePdf } from '../../services/issued-invoices';

interface InvoicePdfButtonProps {
  readonly companyId: string;
  readonly invoiceId: string;
}

// „Свали PDF“ of an issued invoice (INV-219 К6): the PDF is made after the issuing, so the button says „PDF се
// подготвя“ until it is there (asked again every 2 seconds), then it is the link to the file.
export function InvoicePdfButton({ companyId, invoiceId }: InvoicePdfButtonProps) {
  const pdf = useIssuedInvoicePdf(companyId, invoiceId);
  if (pdf.data?.status !== 'ready') {
    return (
      <Button type="button" className="w-full" disabled aria-busy={!pdf.isError}>
        {t(pdf.isError ? 'invoices.pdfFailed' : 'invoices.pdfPending')}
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
