import { Link } from '@tanstack/react-router';
import { Button } from '../../components/button';
import { t } from '../../i18n/t';

export type CompanySectionKey = 'data' | 'periods' | 'chart' | 'tasks' | 'deadlines';

const SECTIONS = [
  { key: 'data', to: '/c/$companyId' },
  { key: 'periods', to: '/c/$companyId/periods' },
  { key: 'chart', to: '/c/$companyId/chart-accounts' },
  { key: 'tasks', to: '/c/$companyId/tasks' },
  { key: 'deadlines', to: '/c/$companyId/deadlines' },
] as const satisfies readonly { key: CompanySectionKey; to: string }[];

interface CompanySectionNavProps {
  readonly companyId: string;
  readonly current: CompanySectionKey;
}

// The sections of the card of a company (INV-83): its data, „Периоди“ and „Сметкоплан“, and „Задачи“ and „Срокове“
// (INV-86 К19), each at its own address under /c/$companyId (ADR-001 §3). The current one is marked for the eye and for
// a screen reader.
export function CompanySectionNav({ companyId, current }: CompanySectionNavProps) {
  return (
    <nav aria-label={t('company.sectionsLabel')} className="flex flex-wrap gap-2">
      {SECTIONS.map((section) => (
        <Button key={section.key} asChild size="sm" variant={section.key === current ? 'inverse' : 'outline'}>
          <Link to={section.to} params={{ companyId }} aria-current={section.key === current ? 'page' : undefined}>
            {t(`company.sections.${section.key}`)}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
