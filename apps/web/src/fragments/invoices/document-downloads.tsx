import { Download } from 'lucide-react';
import { Button } from '../../components/button';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { useDownloadPdf, useDownloadProtocol, useDownloadUbl, type SalesDocument } from '../../services/sales-documents';

// The files of an issued or a void document, in the panel and above its sheet: „Свали PDF“; „Свали UBL“ of an issued
// invoice or note (the file of the e-invoice; a proforma and a void document have none); and of a void document
// „Протокол за анулиране“ (ЗДДС чл. 116, ал. 4; whether it is needed is for the person to say). A click makes the
// file and saves it; when it fails, a line under the buttons says so and the button stays for another try. A document
// the standard of the e-invoice cannot hold has no UBL file: the line says why, in the words of the api. A void number
// that fills a gap has only its PDF: nothing was issued, so there is no protocol. A new kind of file is one more
// button here.
export function DocumentDownloads({ companyId, document }: { readonly companyId: string; readonly document: SalesDocument }) {
  const pdf = useDownloadPdf(companyId, document.id);
  const ubl = useDownloadUbl(companyId, document.id);
  const protocol = useDownloadProtocol(companyId, document.id);
  if (document.status === 'draft') return null;
  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={pdf.isPending} aria-busy={pdf.isPending} onClick={() => pdf.mutate()}>
        <Download aria-hidden="true" />
        {t('invoices.downloadPdf')}
      </Button>
      {document.status === 'issued' && document.kind !== 'proforma' && (
        <Button type="button" size="sm" variant="outline" disabled={ubl.isPending} aria-busy={ubl.isPending} onClick={() => ubl.mutate()}>
          <Download aria-hidden="true" />
          {t('invoices.downloadUbl')}
        </Button>
      )}
      {document.status === 'void' && !document.fillsGap && (
        <Button type="button" size="sm" variant="outline" disabled={protocol.isPending} aria-busy={protocol.isPending} onClick={() => protocol.mutate()}>
          <Download aria-hidden="true" />
          {t('sales.protocol.download')}
        </Button>
      )}
      {pdf.isError && (
        <p role="alert" className="w-full text-sm text-destructive">
          {t('invoices.pdfFailed')}
        </p>
      )}
      {ubl.isError && (
        <p role="alert" className="w-full text-sm text-destructive wrap-break-word">
          {ubl.error instanceof ApiError && ubl.error.code === 'NO_UBL' ? ubl.error.message : t('invoices.ublFailed')}
        </p>
      )}
      {protocol.isError && (
        <p role="alert" className="w-full text-sm text-destructive">
          {t('sales.protocol.failed')}
        </p>
      )}
    </>
  );
}
