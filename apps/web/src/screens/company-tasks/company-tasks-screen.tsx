import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { CalendarClock, CircleAlertIcon, CircleCheck } from 'lucide-react';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { useCompany } from '../../services/companies';
import type { Task } from '../../services/tasks';
import { taskLine, taskSentence, taskTitle } from '../../fragments/tasks/task-labels';
import { UrgencyBadge } from '../../fragments/tasks/task-badges';
import { useCompanyState, useTasks } from '../../services/tasks';
import { CompanyRefreshHeader } from '../../fragments/tasks/company-refresh-header';
import { PageState } from '../../components/page-state';
import { Alert, AlertTitle } from '../../components/alert';
import { Button } from '../../components/button';
import { Card, CardContent } from '../../components/card';
import { ListRow } from '../../components/list-row';
import { t } from '../../i18n/t';

interface CompanyTasksScreenProps {
  readonly companyId: string;
}

// Where a task leads (К17, К23): a deadline to „Срокове“; a finding (in M1 one on the data of the company) to its card.
function targetOf(task: Task): '/c/$companyId' | '/c/$companyId/deadlines' {
  return task.kind === 'deadline' ? '/c/$companyId/deadlines' : '/c/$companyId';
}

interface NextStepProps {
  readonly tone: 'destructive' | 'warning' | 'success';
  readonly text: string;
  readonly action: ReactNode;
}

// The one next step on top, with the one orange button next to its text (К17, К18; A2-mesecat.png: the status block of
// the firm; A1-tablo.png: „Отвори“ on the right of the row): red for a deadline that is passed or near, yellow for other
// work, green when there is none. On a narrow screen the button goes under the text.
function NextStep({ tone, text, action }: NextStepProps) {
  const Icon = tone === 'destructive' ? CircleAlertIcon : tone === 'warning' ? CalendarClock : CircleCheck;
  return (
    <Alert variant={tone} role="status">
      <Icon aria-hidden="true" />
      <div className="col-start-2 flex flex-wrap items-center justify-between gap-3">
        <AlertTitle className="text-xl">{text}</AlertTitle>
        {action}
      </div>
    </Alert>
  );
}

// „Задачи“ at /c/$companyId/tasks (INV-86 К8, К17–К21, К23; ADR-010 "Задачи"): the open tasks of the company in the
// order of the api (by due date, the ones without one last). On top the first of them as the one next step with
// „Отвори“; under it the others as grey rows, each one link. Without tasks: „Всичко е наред“ and „Към таблото“. A page,
// no dialogs; without an access only „Нямаш достъп до тази фирма“ (К14).
export function CompanyTasksScreen({ companyId }: CompanyTasksScreenProps) {
  const company = useCompany(companyId);
  const tasks = useTasks(companyId);
  const state = useCompanyState(companyId);

  if (isNoAccess(company.error) || isNoAccess(tasks.error) || isNoAccess(state.error)) return <CompanyNoAccess />;

  let body: ReactNode;
  if (tasks.isError && tasks.data === undefined) {
    body = <PageState kind="error" title={t('companyTasks.loadError')} onRetry={() => void tasks.refetch()} />;
  } else if (tasks.data === undefined) {
    body = <PageState kind="loading" />;
  } else {
    const [first, ...rest] = tasks.data.items;
    body = (
      <Card>
        <CardContent className="flex flex-col gap-3">
          {first === undefined ? (
            <NextStep
              tone="success"
              text={t('companyTasks.allGood')}
              action={
                <Button asChild>
                  <Link to="/">{t('companyTasks.toDashboard')}</Link>
                </Button>
              }
            />
          ) : (
            <NextStep
              tone={first.urgency === null ? 'warning' : 'destructive'}
              text={taskSentence(first)}
              action={
                <Button asChild>
                  <Link to={targetOf(first)} params={{ companyId }}>
                    {t('companyTasks.open')}
                  </Link>
                </Button>
              }
            />
          )}
          {rest.length > 0 && (
            <ul className="flex flex-col gap-2">
              {rest.map((task) => (
                <li key={task.id}>
                  <ListRow
                    link={<Link to={targetOf(task)} params={{ companyId }} />}
                    title={taskTitle(task)}
                    description={taskLine(task)}
                    end={<UrgencyBadge urgency={task.urgency} />}
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <CompanyRefreshHeader companyId={companyId} companyName={company.data?.name} title={t('companyTasks.title')} back={<Link to="/">{t('companyTasks.back')}</Link>} />
      {body}
    </section>
  );
}
