import { chartAccountTexts, useChartAccounts } from '../../entities/chart-account';
import { CompanySection } from '../../entities/company';
import { Card, CardContent } from '../../shared/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../shared/ui/table';
import { companyChartTexts as t } from './texts';

interface CompanyChartScreenProps {
  readonly companyId: string;
}

// „Сметкоплан“ at /c/$companyId/chart-accounts (INV-83 К5, К6, К14): the accounts of the company by code, with the
// name, the kind and the code by НАП. Read only in M1: nothing here adds, changes, hides or archives an account.
export function CompanyChartScreen({ companyId }: CompanyChartScreenProps) {
  const accounts = useChartAccounts(companyId);

  return (
    <CompanySection
      companyId={companyId}
      section="chart"
      title={t.title}
      description={t.description}
      query={accounts}
      loadError={t.loadError}
      empty={t.empty}
      isEmpty={(data) => data.items.length === 0}
    >
      {(data) => (
        <Card>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{t.code}</TableHead>
                  <TableHead scope="col">{t.name}</TableHead>
                  <TableHead scope="col">{t.type}</TableHead>
                  <TableHead scope="col">{t.napCode}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((account) => (
                  <TableRow key={account.id}>
                    <TableCell className="font-mono">{account.code}</TableCell>
                    <TableCell className="whitespace-normal">{account.name}</TableCell>
                    <TableCell>{chartAccountTexts.types[account.accountType]}</TableCell>
                    <TableCell className="font-mono">{account.napAccountCode ?? t.noNapCode}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </CompanySection>
  );
}
