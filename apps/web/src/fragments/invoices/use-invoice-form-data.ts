import { useEffect, useState } from 'react';
import { INVOICE_CURRENCY } from '@invoicely/shared';
import { isNoAccess } from '../company/company-no-access';
import { todaySofia } from '../../helpers/date';
import { useBankAccounts, type BankAccount } from '../../services/bank-accounts';
import { useCompany } from '../../services/companies';
import { useSequences } from '../../services/sequences';
import { useVatTreatments, type VatTreatment } from '../../services/vat-treatments';
import { numberingOf, type InvoiceNumbering } from './invoice-number';

/** `companyName` is the muted line under the title; it comes before the rest is ready. */
export type InvoiceFormData =
  | { readonly state: 'no-access' | 'loading'; readonly companyName?: string | undefined }
  | { readonly state: 'error'; readonly companyName?: string | undefined; readonly retry: () => void }
  | {
      readonly state: 'ready';
      readonly companyName: string;
      readonly bankAccounts: readonly BankAccount[];
      readonly treatments: readonly VatTreatment[];
      readonly numbering: InvoiceNumbering;
    };

// What „Нова фактура“ and a draft need before the form is drawn: the company (its name and the access), its bank
// bank accounts in the currency of an invoice, what an invoice may carry on `date`, and the sequence of the invoices,
// read anew when the cache holds an old one: „Фактура №“ is filled from it (INV-226 К14), and the next number of before
// an invoice issued a moment ago would be refused. Once the form is drawn, a later refresh does not take it away.
export function useInvoiceFormData(companyId: string, date: string = todaySofia()): InvoiceFormData {
  const company = useCompany(companyId);
  const bankAccounts = useBankAccounts(companyId);
  const treatments = useVatTreatments(companyId, 'invoice', date);
  const sequences = useSequences(companyId);
  const all = [company, bankAccounts, treatments, sequences];
  const [numberingRead, setNumberingRead] = useState(false);
  const numberingCurrent = numberingRead || !sequences.isFetching || sequences.isFetchedAfterMount;
  useEffect(() => {
    if (numberingCurrent && sequences.data !== undefined) setNumberingRead(true);
  }, [numberingCurrent, sequences.data]);

  if (all.some((query) => isNoAccess(query.error))) return { state: 'no-access' };
  if (company.data !== undefined && bankAccounts.data !== undefined && treatments.data !== undefined && sequences.data !== undefined && numberingCurrent) {
    return {
      state: 'ready',
      companyName: company.data.name,
      bankAccounts: bankAccounts.data.items.filter((account) => account.currency === INVOICE_CURRENCY),
      treatments: treatments.data.items,
      numbering: numberingOf(sequences.data.items.find((sequence) => sequence.kind === 'invoice')),
    };
  }
  if (all.some((query) => query.isError)) {
    return { state: 'error', companyName: company.data?.name, retry: () => all.filter((query) => query.isError).forEach((query) => void query.refetch()) };
  }
  return { state: 'loading', companyName: company.data?.name };
}
