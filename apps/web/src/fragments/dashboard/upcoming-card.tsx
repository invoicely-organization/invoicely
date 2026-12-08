import { Fragment, useId } from 'react';
import { Link } from '@tanstack/react-router';
import type { UpcomingDeadline } from '../../services/companies';
import { formatDayMonth } from '../../helpers/date';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/card';
import { ListRow } from '../../components/list-row';
import { SectionLabel } from '../../components/section-label';
import { dayLabel, movedText, upcomingTitle } from './labels';
import { t } from '../../i18n/t';

interface UpcomingCardProps {
  // Today and the 6 days after it, by date.
  readonly week: readonly UpcomingDeadline[];
  // After them, up to 30 days ahead.
  readonly later: readonly UpcomingDeadline[];
}

// The muted line of a row (К17, К20): „12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др.“ with each name a link to
// the deadlines of the firm; the name alone for one firm; then why the deadline moved: „ · 14.11 е събота“.
function Firms({ d }: { readonly d: UpcomingDeadline }) {
  const moved = movedText(d);
  const only = d.companyCount === 1 ? d.companies[0] : undefined;
  return (
    <>
      {only !== undefined ? (
        only.companyName
      ) : (
        <>
          {t('dashboard.firmsCount', { n: d.companyCount })}
          {d.companies.map((c, i) => (
            <Fragment key={c.companyId}>
              {i > 0 && t('dashboard.separator')}
              <Button asChild variant="link" size="inline" className="text-xs">
                <Link to="/c/$companyId/deadlines" params={{ companyId: c.companyId }}>
                  {c.companyName}
                </Link>
              </Button>
            </Fragment>
          ))}
          {d.companyCount > d.companies.length && t('dashboard.andMore')}
        </>
      )}
      {moved !== null && `${t('dashboard.dot')}${moved}`}
    </>
  );
}

// One deadline of one day (К17, К25): the bold title, the line of the firms, and on the right the chips (a reminder,
// the institution) and, for one firm, the dark „Отвори“ to its deadlines.
function UpcomingRow({ d, later }: { readonly d: UpcomingDeadline; readonly later: boolean }) {
  const title = upcomingTitle(d);
  // ГФО has no institution here: it is published in the Търговски регистър, which the task does not name.
  const institution = d.ruleCode === 'annual_financial_statements' ? null : t(`dashboard.institutions.${d.ruleCode}`);
  const only = d.companyCount === 1 ? d.companies[0] : undefined;
  return (
    <ListRow
      title={later ? t('dashboard.laterTitle', { dayMonth: formatDayMonth(d.dueDate), title }) : title}
      description={<Firms d={d} />}
      end={
        <>
          {d.reminder && <Badge variant="secondary">{t('dashboard.reminder')}</Badge>}
          {institution !== null && <Badge variant="secondary">{institution}</Badge>}
          {only !== undefined && (
            <Button asChild variant="inverse" size="sm">
              <Link to="/c/$companyId/deadlines" params={{ companyId: only.companyId }}>
                {t('dashboard.open')}
              </Link>
            </Button>
          )}
        </>
      }
    />
  );
}

// The days of the week, each with its deadlines, in the order of the server.
function byDay(week: readonly UpcomingDeadline[]): UpcomingDeadline[][] {
  const days: UpcomingDeadline[][] = [];
  for (const d of week) {
    const last = days.at(-1);
    if (last?.[0]?.dueDate === d.dueDate) last.push(d);
    else days.push([d]);
  }
  return days;
}

// „Следващите 7 дни“ (К9, К17, К19, К20, К22, К25; ADR-001 §8; A1-tablo.png): a white card with the title and the count
// of the deadlines of the 7 days („3 срока“); each day under its small label in capitals („днес · пн 30.11“ in orange,
// „утре · вт 01.12“, „ср 02.12“); then „По-късно“, up to 30 days ahead, the date before the title. One row per deadline
// of a day for all the firms that have it, not a row per firm.
export function UpcomingCard({ week, later }: UpcomingCardProps) {
  const titleId = useId();
  return (
    <Card role="region" aria-labelledby={titleId}>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle>
          <h2 id={titleId}>{t('dashboard.week')}</h2>
        </CardTitle>
        {week.length > 0 && <Badge variant="warning">{t('dashboard.weekCount', { n: week.length })}</Badge>}
      </CardHeader>
      <CardContent className="grid gap-4">
        {week.length === 0 ? (
          <p className="text-muted-foreground">{t('dashboard.noWeek')}</p>
        ) : (
          byDay(week).map((day) => {
            const first = day[0];
            if (first === undefined) return null;
            return (
              <div key={first.dueDate} className="grid gap-2">
                <SectionLabel asChild variant={first.daysLeft === 0 ? 'accent' : 'default'}>
                  <h3>{dayLabel(first.dueDate, first.daysLeft)}</h3>
                </SectionLabel>
                {day.map((d) => (
                  <UpcomingRow key={`${d.ruleCode} ${d.period}`} d={d} later={false} />
                ))}
              </div>
            );
          })
        )}
        {later.length > 0 && (
          <div className="grid gap-2">
            <SectionLabel asChild>
              <h3>{t('dashboard.later')}</h3>
            </SectionLabel>
            {later.map((d) => (
              <UpcomingRow key={`${d.ruleCode} ${d.period} ${d.dueDate}`} d={d} later />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
