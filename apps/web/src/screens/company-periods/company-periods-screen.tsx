import { CompanySection } from '../../entities/company';
import { periodTexts, usePeriods } from '../../entities/period';
import { formatDate, formatPeriod } from '../../shared/date';
import { Badge } from '../../shared/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../../shared/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../shared/ui/table';
import { companyPeriodsTexts as t } from './texts';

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
      title={t.title}
      description={t.description}
      query={periods}
      loadError={t.loadError}
      empty={t.empty}
      isEmpty={(data) => data.items.length === 0}
    >
      {(data) => (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t.fiscalYears}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              {data.fiscalYears.map((year) => (
                <p key={year.year} className="tabular-nums">
                  {t.fiscalYear(year.year, formatDate(year.startDate), formatDate(year.endDate))}
                </p>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t.months}</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">{t.month}</TableHead>
                    <TableHead scope="col">{t.kind}</TableHead>
                    <TableHead scope="col">{t.state}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((period) => (
                    <TableRow key={`${period.period}-${period.kind}`}>
                      <TableCell>{formatPeriod(period.period)}</TableCell>
                      <TableCell>{periodTexts.kinds[period.kind]}</TableCell>
                      <TableCell>
                        {period.lockedAt === null ? (
                          <Badge variant="secondary">{periodTexts.open}</Badge>
                        ) : (
                          <Badge variant="outline">{periodTexts.locked}</Badge>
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
