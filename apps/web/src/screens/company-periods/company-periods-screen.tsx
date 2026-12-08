import { CompanySection } from '../../fragments/company/company-section';
import { usePeriods } from '../../services/periods';
import { formatDate, formatPeriod } from '../../helpers/date';
import { Badge } from '../../components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/table';
import { t } from '../../i18n/t';

interface CompanyPeriodsScreenProps {
  readonly companyId: string;
}

// „Периоди“ at /c/$companyId/periods (INV-83 К2, К3, К4, К7): the fiscal years of the company and its months from the
// start date, one row for a month and a kind, each open until M4 brings the locking. Read only.
export function CompanyPeriodsScreen({ companyId }: CompanyPeriodsScreenProps) {
  const periods = usePeriods(companyId);

  return (
    <CompanySection
      companyId={companyId}
      section="periods"
      title={t('companyPeriods.title')}
      description={t('companyPeriods.description')}
      query={periods}
      loadError={t('companyPeriods.loadError')}
      empty={t('companyPeriods.empty')}
      isEmpty={(data) => data.items.length === 0}
    >
      {(data) => (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t('companyPeriods.fiscalYears')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              {data.fiscalYears.map((year) => (
                <p key={year.year} className="tabular-nums">
                  {t('companyPeriods.fiscalYear', { year: year.year, from: formatDate(year.startDate), to: formatDate(year.endDate) })}
                </p>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('companyPeriods.months')}</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">{t('companyPeriods.month')}</TableHead>
                    <TableHead scope="col">{t('companyPeriods.kind')}</TableHead>
                    <TableHead scope="col">{t('companyPeriods.state')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((period) => (
                    <TableRow key={`${period.period}-${period.kind}`}>
                      <TableCell>{formatPeriod(period.period)}</TableCell>
                      <TableCell>{t(`period.kinds.${period.kind}`)}</TableCell>
                      <TableCell>
                        {period.lockedAt === null ? (
                          <Badge variant="secondary">{t('period.open')}</Badge>
                        ) : (
                          <Badge variant="outline">{t('period.locked')}</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </CompanySection>
  );
}
