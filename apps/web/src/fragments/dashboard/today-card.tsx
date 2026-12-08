import { useId } from 'react';
import { Link } from '@tanstack/react-router';
import { CompanyStateBadge } from '../company/company-state';
import type { DashboardCompany } from '../../services/companies';
import { Button } from '../../components/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/card';
import { ListRow } from '../../components/list-row';
import { nextActionText } from './labels';
import { t } from '../../i18n/t';

interface TodayCardProps {
  readonly companies: readonly DashboardCompany[];
  // The red and yellow companies, all of them: "Виж всички (N)".
  readonly total: number;
  readonly onSeeAll: () => void;
}

// „Днес“ (К7, К8, К12, К25; ADR-001 §8): a white card with its title; up to 10 red and yellow companies in the order of
// the server, each a grey row with the name, the next action, the chip of the state and the dark „Отвори“ to its
// deadlines; under them „Виж всички (N)“, a link that filters the list to the red and yellow ones.
export function TodayCard({ companies, total, onSeeAll }: TodayCardProps) {
  const titleId = useId();
  return (
    <Card role="region" aria-labelledby={titleId}>
      <CardHeader>
        <CardTitle>
          <h2 id={titleId}>{t('dashboard.today')}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {companies.length === 0 ? (
          <p className="text-muted-foreground">{t('dashboard.noToday')}</p>
        ) : (
          <ul className="grid gap-2">
            {companies.map((c) => (
              <li key={c.companyId}>
                <ListRow
                  title={c.companyName}
                  description={c.nextAction === null ? undefined : nextActionText(c.nextAction)}
                  end={
                    <>
                      <CompanyStateBadge state={c.state} />
                      <Button asChild variant="inverse" size="sm">
                        <Link to="/c/$companyId/deadlines" params={{ companyId: c.companyId }}>
                          {t('dashboard.open')}
                        </Link>
                      </Button>
                    </>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {companies.length > 0 && (
        <CardFooter>
          <Button type="button" variant="link" size="inline" onClick={onSeeAll}>
            {t('dashboard.seeAll', { n: total })}
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
