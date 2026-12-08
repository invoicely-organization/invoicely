import { FindingAlert } from './finding-alert';
import { useCompanyFindings } from '../../services/findings';
import { FindingDismissButton } from './finding-dismiss-button';
import { PageState } from '../../components/page-state';
import { t } from '../../i18n/t';

interface CompanyFindingsProps {
  readonly companyId: string;
}

// The open findings of the company on its card (INV-84 К1–К7, К11), each with "Наред е". The panel has no place of its
// own until there is a finding: while it loads and when there is none it shows nothing; when it does not load it says
// so with "Опитай пак" (ADR-001 §13).
export function CompanyFindings({ companyId }: CompanyFindingsProps) {
  const findings = useCompanyFindings(companyId);

  if (findings.data === undefined) {
    if (!findings.isError) return null;
    return <PageState kind="error" title={t('companyCard.findingsLoadError')} onRetry={() => void findings.refetch()} />;
  }
  if (findings.data.items.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      {findings.data.items.map((finding) => (
        <FindingAlert
          key={finding.id}
          finding={finding}
          action={<FindingDismissButton companyId={companyId} finding={finding} />}
        />
      ))}
    </div>
  );
}
