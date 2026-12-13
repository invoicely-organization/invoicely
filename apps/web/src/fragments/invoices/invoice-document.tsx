import { Download } from 'lucide-react';
import { Button } from '../../components/button';
import { formatDecimalText } from '../../components/decimal-text';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/table';
import { formatDate } from '../../helpers/date';
import { groupedIban } from '../../helpers/iban';
import { formatMoney, formatUnitPrice } from '../../helpers/money';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import { useDownloadIssuedInvoicePdf, type IssuedInvoice } from '../../services/issued-invoices';
import { vatRowLabel } from './invoice-values';

// An issued invoice: the document and „Свали PDF“.

type Party = NonNullable<IssuedInvoice['counterparty']>;

function PartyBlock({ title, party }: { readonly title: string; readonly party: Party | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-2xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</p>
      <p className="font-semibold">{party?.name}</p>
      {party !== null && party.eik !== null && <p className="text-sm text-muted-foreground">{t('invoices.party.eik', { eik: party.eik })}</p>}
      {party !== null && party.vatNumber !== null && <p className="text-sm text-muted-foreground">{t('invoices.party.vat', { vatNumber: party.vatNumber })}</p>}
      {party !== null && party.address !== null && <p className="text-sm text-muted-foreground">{party.address}</p>}
    </div>
  );
}

// The issued invoice as a document (INV-219 К5; the approved sketch): the kind and the number, the dates, the two
// sides as they were at the issuing (ADR-003 §7), the lines and the sums, and how it is paid. Nothing here is changed.
export function InvoiceDocument({ invoice }: { readonly invoice: IssuedInvoice }) {
  const { issuer, totals } = invoice;
  return (
    <article className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xl font-bold tracking-tight">{t('invoices.document.kind')}</p>
          <p className="text-sm text-muted-foreground">{t('invoices.document.number', { number: invoice.number ?? '' })}</p>
        </div>
        <div className="text-sm text-muted-foreground md:text-right">
          <p>{t('invoices.document.issueDate', { date: formatDate(invoice.issueDate) })}</p>
          <p>{t('invoices.document.taxEventDate', { date: formatDate(invoice.taxEventDate) })}</p>
          {invoice.dueDate !== null && <p>{t('invoices.document.dueDate', { date: formatDate(invoice.dueDate) })}</p>}
        </div>
      </header>
      <div className="grid gap-5 md:grid-cols-2">
        <PartyBlock title={t('invoices.document.issuer')} party={issuer} />
        <PartyBlock title={t('invoices.document.recipient')} party={invoice.counterparty} />
      </div>
      <Table aria-label={t('invoices.document.lines')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('invoices.line.description')}</TableHead>
            <TableHead className="text-right">{t('invoices.document.quantity')}</TableHead>
            <TableHead className="text-right">{t('invoices.document.price')}</TableHead>
            <TableHead className="text-right">{t('invoices.line.value')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoice.lines.map((line, index) => (
            <TableRow key={index}>
              <TableCell>{line.description}</TableCell>
              <TableCell className="text-right tabular-nums">{t('invoices.document.quantityOf', { quantity: formatDecimalText(line.quantity), unit: unitShortName(line.unitCode) })}</TableCell>
              <TableCell className="text-right tabular-nums">{formatUnitPrice(line.unitPrice)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(line.netCents, invoice.currency)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <dl className="flex flex-col gap-1 self-end text-sm md:w-72">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t('invoices.totals.net')}</dt> <dd className="tabular-nums">{formatMoney(totals.netCents, invoice.currency)}</dd>
        </div>
        {invoice.vatBreakdown.map((row) => (
          <div key={row.vatTreatmentId} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{vatRowLabel(row)}</dt> <dd className="tabular-nums">{formatMoney(row.vatCents, invoice.currency)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t pt-1 text-base font-bold">
          <dt>{t('invoices.totals.label')}</dt> <dd className="tabular-nums">{formatMoney(totals.grossCents, invoice.currency)}</dd>
        </div>
      </dl>
      {invoice.vatBreakdown
        .filter((row) => row.legalBasis !== null)
        .map((row) => (
          <p key={row.vatTreatmentId} className="text-sm text-muted-foreground">
            {t('invoices.document.legalBasis', { basis: row.legalBasis ?? '' })}
          </p>
        ))}
      {invoice.note !== null && <p className="text-sm whitespace-pre-line">{invoice.note}</p>}
      <footer className="flex flex-col gap-1 border-t pt-4 text-sm text-muted-foreground">
        {issuer.iban !== null && <p>{t('invoices.document.payment', { iban: groupedIban(issuer.iban), bank: issuer.bankName ?? '' })}</p>}
        <p>{t('invoices.document.madeIn')}</p>
      </footer>
    </article>
  );
}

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
