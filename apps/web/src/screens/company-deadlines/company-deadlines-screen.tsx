import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { useCompany } from '../../services/companies';
import type { Deadline } from '../../services/tasks';
import { deadlineLine, deadlineTitle, monthLabel, reminderLine, reminderTitle } from '../../fragments/tasks/task-labels';
import { ReminderBadge, UrgencyBadge } from '../../fragments/tasks/task-badges';
import { useCompanyState, useDeadlines } from '../../services/tasks';
import { CompanyRefreshHeader } from '../../fragments/tasks/company-refresh-header';
import { PageState } from '../../components/page-state';
import { Button } from '../../components/button';
import { Card, CardContent } from '../../components/card';
import { ListRow } from '../../components/list-row';
import { SectionLabel } from '../../components/section-label';
import { t } from '../../i18n/t';

interface CompanyDeadlinesScreenProps {
  readonly companyId: string;
}

// The deadlines in groups by the month of the due date, in the order of the api (by due date).
function byDueMonth(deadlines: readonly Deadline[]): { month: string; items: Deadline[] }[] {
  const groups: { month: string; items: Deadline[] }[] = [];
  for (const d of deadlines) {
    const month = d.dueDate.slice(0, 7);
    const last = groups.at(-1);
    if (last?.month === month) last.items.push(d);
    else groups.push({ month, items: [d] });
  }
  return groups;
}

function Group({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <SectionLabel asChild>
        <h2>{label}</h2>
      </SectionLabel>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

// „Срокове“ at /c/$companyId/deadlines (INV-86 К1–К4, К7, К19–К22, К24): the legal deadlines of the company from the
// month of its start date to 3 months ahead, in groups by the month of the due date, each a grey row without a click
// with its chip; under them the group „Напомняния“. Without a legal deadline: the muted text and „Към данните на
// фирмата“, the one orange button of the screen. A page, no dialogs; without an access only „Нямаш достъп до тази
// фирма“ (К14).
export function CompanyDeadlinesScreen({ companyId }: CompanyDeadlinesScreenProps) {
  const company = useCompany(companyId);
  const deadlines = useDeadlines(companyId);
  const state = useCompanyState(companyId);

  if (isNoAccess(company.error) || isNoAccess(deadlines.error) || isNoAccess(state.error)) return <CompanyNoAccess />;

  let body: ReactNode;
  if (deadlines.isError && deadlines.data === undefined) {
    body = <PageState kind="error" title={t('companyDeadlines.loadError')} onRetry={() => void deadlines.refetch()} />;
  } else if (deadlines.data === undefined) {
    body = <PageState kind="loading" />;
  } else {
    const { items, reminders } = deadlines.data;
    body = (
      <Card>
        <CardContent className="flex flex-col gap-6">
          {items.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-muted-foreground">{t('companyDeadlines.none')}</p>
              <Button asChild>
                <Link to="/c/$companyId" params={{ companyId }}>
                  {t('companyDeadlines.toCompanyData')}
                </Link>
              </Button>
            </div>
          ) : (
            byDueMonth(items).map((group) => (
              <Group key={group.month} label={monthLabel(group.month)}>
                {group.items.map((d) => (
                  <li key={d.id}>
                    <ListRow
                      title={deadlineTitle(d.ruleCode, d.period)}
                      description={deadlineLine(d)}
                      end={<UrgencyBadge urgency={d.urgency} />}
                    />
                  </li>
                ))}
              </Group>
            ))
          )}
          {reminders.length > 0 && (
            <Group label={t('companyDeadlines.reminders')}>
              {reminders.map((r) => (
                <li key={r.ruleCode}>
                  <ListRow title={reminderTitle(r)} description={reminderLine(r)} end={<ReminderBadge />} />
                </li>
              ))}
            </Group>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <CompanyRefreshHeader
        companyId={companyId}
        companyName={company.data?.name}
        title={t('companyDeadlines.title')}
        back={
          <Link to="/c/$companyId/tasks" params={{ companyId }}>
            {t('companyDeadlines.back')}
          </Link>
        }
      />
      {body}
    </section>
  );
}
