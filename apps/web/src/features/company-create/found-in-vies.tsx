import type { EikFound } from './eik-step';
import { companyCreateTexts as t } from './texts';

// What "Намери" gave, at the top of the step "Данни" (INV-210, the table of "Какво правим"; К3, К5, К13): for a found
// company the line "Намерихме фирмата във VIES." and under it a column of pairs with a muted label; else the line that
// says the data is typed by hand.
export function FoundInVies({ vies }: { readonly vies: EikFound['vies'] }) {
  if (vies.status !== 'found') {
    return <p className="text-sm text-muted-foreground">{vies.status === 'not_found' ? t.viesNoData : t.viesDown}</p>;
  }
  const pairs = [
    [t.foundCompany, vies.name],
    [t.foundAddress, vies.address],
    [t.foundVat, t.vatRegistered],
  ] as const;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t.found}</p>
      <dl className="flex flex-col gap-2">
        {pairs.map(([label, value]) =>
          value === null ? null : (
            <div key={label} className="flex gap-4">
              <dt className="w-32 shrink-0 text-sm text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </div>
          ),
        )}
      </dl>
    </div>
  );
}
