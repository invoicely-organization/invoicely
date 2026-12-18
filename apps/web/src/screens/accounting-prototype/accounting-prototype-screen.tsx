// PROTOTYPE, throwaway. The question: what should the sector „Контиране и сметкоплан“ look like? Four sections of the
// new group „Счетоводство“ in the real frame A+, each with three structurally different variants on `?v=A|B|C`,
// switched with the dark bar at the bottom (or ← →):
//   /c/<фирма>/posting        „Осчетоводяване“: how a sales invoice or an expense gets its entry
//   /c/<фирма>/journal        „Статии“: the chronological register
//   /c/<фирма>/trial-balance  „Оборотна ведомост“
//   /c/<фирма>/accounts       „Сметкоплан“
// The data are in data.ts, in memory: posting a document adds its entry to „Статии“ and to the turnover sheet.
import { useCompany } from '../../services/companies';
import { PageHeader } from '../../components/page-header';
import { PrototypeSwitcher } from '../../components/prototype-switcher';
import { companyLine } from '../../fragments/company/company-line';
import { AccountsA, AccountsB, AccountsC } from './accounts';
import { JournalA, JournalB, JournalC } from './journal';
import { PostingA, PostingB, PostingC } from './posting';
import { TrialBalanceA, TrialBalanceB, TrialBalanceC } from './trial-balance';

export type PrototypeScreen = 'posting' | 'journal' | 'trial-balance' | 'accounts';

export interface VariantProps {
  /** Opens another section of the prototype, e.g. the general ledger card of an account. */
  readonly onGo: (to: PrototypeScreen, search: Record<string, string>) => void;
  /** The account of `?a=` (the card of an account in „Статии“ C). */
  readonly account: string | null;
}

const SCREENS: Record<PrototypeScreen, { readonly title: string; readonly variants: readonly { readonly key: string; readonly name: string; readonly C: (p: VariantProps) => React.ReactNode }[] }> = {
  posting: {
    title: 'Осчетоводяване',
    variants: [
      { key: 'A', name: 'Предложена статия, човек одобрява', C: PostingA },
      { key: 'B', name: 'Автоматично, човек решава само въпросите', C: PostingB },
      { key: 'C', name: 'Ръчна статия с шаблон', C: PostingC },
    ],
  },
  journal: {
    title: 'Статии',
    variants: [
      { key: 'A', name: 'Хронологичен регистър, ред на кореспонденция', C: JournalA },
      { key: 'B', name: 'Статията с редовете си', C: JournalB },
      { key: 'C', name: 'Главна книга по сметка', C: JournalC },
    ],
  },
  'trial-balance': {
    title: 'Оборотна ведомост',
    variants: [
      { key: 'A', name: 'Шестте колони', C: TrialBalanceA },
      { key: 'B', name: 'Крайните салда, шестте при отваряне', C: TrialBalanceB },
      { key: 'C', name: 'По класове, двойка колони по избор', C: TrialBalanceC },
    ],
  },
  accounts: {
    title: 'Сметкоплан',
    variants: [
      { key: 'A', name: 'Дърво по класове', C: AccountsA },
      { key: 'B', name: 'Таблица с търсене', C: AccountsB },
      { key: 'C', name: 'Къде отива всичко', C: AccountsC },
    ],
  },
};

interface Props {
  readonly screen: PrototypeScreen;
  readonly companyId: string;
  readonly variant: string;
  readonly account: string | null;
  readonly onVariant: (v: string) => void;
  readonly onGo: VariantProps['onGo'];
}

export function AccountingPrototypeScreen({ screen, companyId, variant, account, onVariant, onGo }: Props) {
  const company = useCompany(companyId);
  const s = SCREENS[screen];
  const v = s.variants.find((x) => x.key === variant) ?? s.variants[0];
  if (v === undefined) return null;
  const Variant = v.C;
  return (
    <section className="flex min-w-0 flex-col gap-stack pb-16">
      <PageHeader title={s.title} description={companyLine(company.data)} />
      <Variant key={`${screen}-${v.key}`} onGo={onGo} account={account} />
      <PrototypeSwitcher variants={s.variants} current={v.key} onChange={onVariant} />
    </section>
  );
}
