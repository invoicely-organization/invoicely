import { invoiceAddressOf } from '@invoicely/shared';
import { t } from '../../i18n/t';
import { useCounterparty } from '../../services/counterparties';

interface InvoiceCounterpartyBoxProps {
  readonly companyId: string;
  readonly counterpartyId: string;
}

// Under the chosen counterparty (the sketch of „Нова фактура“): who the invoice is for, as it will be printed: the
// name, then „ЕИК … · ДДС … · адрес“. While the counterparty loads, or when the read fails, the box is not drawn: the
// field above already names the choice.
export function InvoiceCounterpartyBox({ companyId, counterpartyId }: InvoiceCounterpartyBoxProps) {
  const { data } = useCounterparty(companyId, counterpartyId);
  if (data === undefined) return null;
  const parts = [
    data.eik === null ? null : t('invoices.party.eik', { eik: data.eik }),
    data.vatNumber === null ? null : t('invoices.party.vat', { vatNumber: data.vatNumber }),
    invoiceAddressOf(data),
  ].filter((part) => part !== null);
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-muted px-4.5 py-3.5">
      <p className="font-semibold">{data.name}</p>
      {parts.length > 0 && <p className="text-sm text-muted-foreground">{parts.join(t('invoices.partSeparator'))}</p>}
    </div>
  );
}
