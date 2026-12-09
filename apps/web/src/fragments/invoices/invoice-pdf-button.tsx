import { Download } from 'lucide-react';
import { Button } from '../../components/button';
import { t } from '../../i18n/t';
import { useDownloadIssuedInvoicePdf } from '../../services/issued-invoices';

interface InvoicePdfButtonProps {
  readonly companyId: string;
  readonly invoiceId: string;
}

// „Свали PDF“ of an issued invoice (INV-228 К6, К8): ready at once after „Издай“; a click makes the file and saves it.
// When it fails, a line under the button says so and the button stays for another try.
export function InvoicePdfButton({ companyId, invoiceId }: InvoicePdfButtonProps) {
  const download = useDownloadIssuedInvoicePdf(companyId, invoiceId);
  return (
    <div className="grid gap-2">
      <Button type="button" className="w-full" disabled={download.isPending} aria-busy={download.isPending} onClick={() => download.mutate()}>
        <Download aria-hidden="true" />
        {t('invoices.downloadPdf')}
      </Button>
      {download.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('invoices.pdfFailed')}
        </p>
      )}
    </div>
  );
}
