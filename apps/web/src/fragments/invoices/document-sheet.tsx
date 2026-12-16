import { useState } from 'react';
import { FileText } from 'lucide-react';
import { Button } from '../../components/button';
import { PageState } from '../../components/page-state';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { cn } from '../../components/utils';
import { t } from '../../i18n/t';
import { useDocumentSheet, type DocumentSheet, type SalesDocument } from '../../services/sales-documents';
import { DocumentDownloads } from './document-downloads';

interface ShowDocumentProps {
  readonly companyId: string;
  readonly document: SalesDocument;
  /** „Фактура № 0000000101“. */
  readonly title: string;
}

// „Покажи документа“ of an issued or a void document: a wide panel from the right (up to 80rem; on a phone the whole
// screen) with the downloads and, under them, the document as a sheet A4, as the counterparty gets it. The sheet is
// the answer of the api (the rule of packages/domain the PDF is drawn from too): every text on it comes ready, and
// nothing is worked out or worded here. A void number that fills a gap went to nobody: its sheet is the document the
// company keeps for it.
export function ShowDocument({ companyId, document, title }: ShowDocumentProps) {
  const [open, setOpen] = useState(false);
  const sheet = useDocumentSheet(companyId, document.id, open);

  let body;
  if (sheet.data !== undefined) body = <Paper sheet={sheet.data} />;
  else if (sheet.isError) body = <PageState kind="error" title={t('sales.sheet.loadError')} onRetry={() => void sheet.refetch()} />;
  else body = <PageState kind="loading" />;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FileText aria-hidden="true" />
        {t('sales.sheet.show')}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-sheet-wide bg-muted max-md:rounded-none max-md:p-3 lg:p-8">
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
            {document.counterparty !== null && <SheetDescription>{t('sales.sheet.description', { name: document.counterparty.name })}</SheetDescription>}
            {document.fillsGap && <SheetDescription>{t('sales.sheet.keptDescription')}</SheetDescription>}
          </SheetHeader>
          <div className="flex flex-wrap gap-2">
            <DocumentDownloads companyId={companyId} document={document} />
          </div>
          {body}
        </SheetContent>
      </Sheet>
    </>
  );
}

function Party({ side }: { readonly side: NonNullable<DocumentSheet['recipient']> }) {
  return (
    <div className="min-w-0 text-sm">
      <p className="text-xs text-muted-foreground">{side.label}</p>
      <p className="font-semibold wrap-break-word">{side.name}</p>
      {side.details.map((detail) => (
        <p key={detail} className="wrap-break-word">
          {detail}
        </p>
      ))}
    </div>
  );
}

// The sheet A4, in the order of the PDF: the heading, on a void document the stamp across the sheet, the two sides,
// the lines, the sums and what stands under them. On a narrow screen only the table of the lines moves sideways. A
// sheet without a recipient and without a table (a void number that fills a gap) shows neither.
function Paper({ sheet }: { readonly sheet: DocumentSheet }) {
  return (
    <article className="mx-auto flex w-full max-w-5xl flex-col gap-6 rounded-2xl bg-white p-5 text-foreground shadow-sm ring-1 ring-border md:aspect-a4 md:gap-8 md:p-16">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <h3 className="font-display text-2xl font-bold tracking-tight wrap-break-word">{sheet.title}</h3>
          {sheet.copy !== null && <p className="text-sm">{sheet.copy}</p>}
        </div>
        {sheet.stamp !== null && (
          <p className="rounded-xl border-4 border-destructive px-2 py-2 text-center font-display text-3xl font-extrabold tracking-widest text-destructive sm:py-3 sm:text-5xl">{sheet.stamp}</p>
        )}
        <div className="text-sm">
          {sheet.link !== null && <p className="wrap-break-word">{sheet.link}</p>}
          {sheet.facts.map((fact) => (
            <p key={fact.label} className="wrap-break-word">
              {fact.label}: {fact.value}
            </p>
          ))}
          {sheet.voidReason !== null && <p className="mt-1 font-semibold wrap-break-word">{sheet.voidReason}</p>}
        </div>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <Party side={sheet.supplier} />
        {sheet.recipient !== null && <Party side={sheet.recipient} />}
      </div>
      {sheet.columns.length > 0 && <Lines sheet={sheet} />}
    </article>
  );
}

// The table of the lines, the sums and what stands under them.
function Lines({ sheet }: { readonly sheet: DocumentSheet }) {
  return (
    <>
      <div role="region" aria-label={t('sales.sheet.lines')} tabIndex={0} className="-mx-5 overflow-x-auto px-5 outline-none focus-visible:ring-2 focus-visible:ring-ring md:mx-0 md:px-0">
        <table className="w-full min-w-paper-lines text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-y">
              {sheet.columns.map((column) => (
                <th key={column.title} scope="col" className={cn('px-1 py-2 font-medium', column.align === 'right' ? 'text-right' : 'text-left')}>
                  {column.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, index) => (
              <tr key={index} className="border-b align-top">
                {row.map((cell, place) => (
                  <td key={place} className={cn('px-1 py-2', sheet.columns[place]?.align === 'right' ? 'text-right whitespace-nowrap tabular-nums' : 'text-left wrap-break-word')}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col items-end gap-1 text-sm">
        <dl className="flex w-full flex-col gap-1 sm:w-96">
          {sheet.sums.map((sum) => (
            <div key={sum.label} className={cn('flex justify-between gap-4', sum.strong && 'border-t pt-1.5 text-base font-bold')}>
              <dt className="min-w-0 wrap-break-word">{sum.label}:</dt> <dd className="shrink-0 tabular-nums">{sum.value}</dd>
            </div>
          ))}
        </dl>
        {sheet.grounds.map((ground) => (
          <p key={ground} className="text-right text-xs wrap-break-word">
            {ground}
          </p>
        ))}
      </div>
      <div className="flex flex-col gap-3 text-sm">
        <div>
          {sheet.remarks.map((remark) => (
            <p key={remark} className="wrap-break-word">
              {remark}
            </p>
          ))}
        </div>
        {sheet.reason !== null && <p className="wrap-break-word">{sheet.reason}</p>}
        {sheet.note !== null && <p className="whitespace-pre-line wrap-break-word">{sheet.note}</p>}
        {sheet.issuedBy !== null && <p className="wrap-break-word">{sheet.issuedBy}</p>}
      </div>
    </>
  );
}
