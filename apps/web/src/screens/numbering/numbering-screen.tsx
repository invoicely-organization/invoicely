import { Link } from '@tanstack/react-router';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { useCompany } from '../../services/companies';
import { useSequences } from '../../services/sequences';
import { PageState } from '../../components/page-state';
import { PageHeader } from '../../components/page-header';
import { SequenceRow } from '../../fragments/sequences/sequence-row';
import { t } from '../../i18n/t';

interface NumberingScreenProps {
  readonly companyId: string;
}

// The screen "Номерация" (INV-161) at /c/$companyId/numbering: the sequences of the company, each with its start number
// set once (ADR-009 §4), under the explanation of where the numbering goes on from. The states of ADR-001 §13; 403 is
// only "Нямаш достъп до тази фирма" with a link to the dashboard, nothing of the company (ADR-001 §11), as on its other
// screens. INV-217 К5: the start of the screen is PageHeader: „Табло“, the title „Номерация“ and under it the name of
// the company; the explanation stands under it, above the sequences.
export function NumberingScreen({ companyId }: NumberingScreenProps) {
  const company = useCompany(companyId);
  const sequences = useSequences(companyId);

  if (isNoAccess(company.error) || isNoAccess(sequences.error)) return <CompanyNoAccess />;

  let body;
  if (sequences.isError && sequences.data === undefined) {
    body = (
      <PageState kind="error" title={t('numberingScreen.loadError')} onRetry={() => void sequences.refetch()} />
    );
  } else if (sequences.data === undefined) {
    body = <PageState kind="loading" />;
  } else if (sequences.data.items.length === 0) {
    body = <PageState kind="empty" title={t('numberingScreen.empty')} />;
  } else {
    body = (
      <div className="flex flex-col gap-4">
        {sequences.data.items.map((sequence) => (
          <SequenceRow key={sequence.kind} companyId={companyId} sequence={sequence} />
        ))}
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        back={<Link to="/">{t('company.back')}</Link>}
        title={t('numberingScreen.title')}
        description={company.data?.name}
      />
      <p className="text-muted-foreground">{t('numberingScreen.explanation')}</p>
      {body}
    </section>
  );
}
