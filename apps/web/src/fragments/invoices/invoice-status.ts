import type { StatusTone } from '../../components/status-badge';
import { t } from '../../i18n/t';
import type { IssuedInvoiceRow } from '../../services/issued-invoices';

type Status = IssuedInvoiceRow['status'];

const TONE: Readonly<Record<Status, StatusTone>> = { draft: 'neutral', issued: 'success', void: 'error' };

/** The badge of an invoice by its status: „чернова“ grey, „издадена“ green, „анулирана“ red. */
export function invoiceStatusBadge(status: Status): { readonly tone: StatusTone; readonly label: string } {
  return { tone: TONE[status], label: t(`invoices.status.${status}`) };
}
