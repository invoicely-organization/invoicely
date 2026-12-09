import type { ReactNode } from 'react';
import { DetailsSummary, SummaryValue } from '../../components/details-summary';
import { t } from '../../i18n/t';
import type { CounterpartyValues } from './counterparty-values';

interface CounterpartyDetailsSummaryProps {
  readonly values: CounterpartyValues;
  /** „Нов контрагент“ says the type too; on the card the type is a field of its own. */
  readonly withType: boolean;
  /** The text of the link that opens the details, e.g. „Промени вид, име, латиница, сметки“. */
  readonly changeLabel: string;
  readonly onChange: () => void;
}

// The details of a counterparty while they are collapsed (INV-223 К4, К11; the rule "details hidden" of the flow
// sketches): one muted line that says what they hold now, and the link that opens them.
export function CounterpartyDetailsSummary({ values, withType, changeLabel, onChange }: CounterpartyDetailsSummaryProps) {
  const nameLatin = values.nameLatin.trim();
  const parts: ReactNode[] = [
    nameLatin === '' ? t('counterparties.summary.noNameLatin') : t('counterparties.summary.nameLatin', { name: nameLatin }),
    values.ibans.length === 0 ? t('counterparties.summary.noIbans') : t('counterparties.summary.ibans', { n: values.ibans.length }),
    t(values.related ? 'counterparties.summary.related' : 'counterparties.summary.notRelated'),
  ];
  if (withType) {
    parts.unshift(<SummaryValue label={t('counterparties.summary.type')} value={t(`counterparties.typeInLine.${values.type}`)} />);
  }
  return <DetailsSummary label={t('counterparties.details')} parts={parts} changeLabel={changeLabel} onChange={onChange} />;
}
