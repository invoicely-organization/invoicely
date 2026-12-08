import { KeyValue, KeyValueList } from '../../components/key-value-list';
import type { EikFound } from '../../services/companies';
import { t } from '../../i18n/t';

// What "Намери" gave, at the top of the step "Данни" (INV-210, the table of "Какво правим"; К3, К5, К13): for a found
// company the line "Намерихме фирмата във VIES." and under it a column of pairs with a muted label in a column of one
// width (KeyValueList, INV-217 К6); a pair VIES did not give is left out; else the line that says the data is typed by
// hand.
export function FoundInVies({ vies }: { readonly vies: EikFound['vies'] }) {
  if (vies.status !== 'found') {
    return <p className="text-sm text-muted-foreground">{vies.status === 'not_found' ? t('companyCreate.viesNoData') : t('companyCreate.viesDown')}</p>;
  }
  const pairs = [
    [t('companyCreate.foundCompany'), vies.name],
    [t('companyCreate.foundAddress'), vies.address],
    [t('companyCreate.foundVat'), t('companyCreate.vatRegistered')],
  ] as const;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t('companyCreate.found')}</p>
      <KeyValueList>
        {pairs.map(([label, value]) =>
          value === null ? null : (
            <KeyValue key={label} label={label}>
              {value}
            </KeyValue>
          ),
        )}
      </KeyValueList>
    </div>
  );
}
