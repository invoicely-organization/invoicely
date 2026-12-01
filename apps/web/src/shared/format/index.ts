// shared/format: values as text on the screen, in Bulgarian (ADR-001 §7). `money` is the only place of the frontend
// that works on sums (ADR-001 §5): MoneyCell and the screens show a sum only through it.
export { formatMoney, formatMoneyAmount } from './money';
export { groupThousands, NO_BREAK_SPACE } from './number';
