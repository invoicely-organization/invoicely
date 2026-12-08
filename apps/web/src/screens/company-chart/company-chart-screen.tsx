import { useChartAccounts } from '../../services/chart-accounts';
import { CompanySection } from '../../fragments/company/company-section';
import { Card, CardContent } from '../../components/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/table';
import { t } from '../../i18n/t';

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
      title={t('companyChart.title')}
      description={t('companyChart.description')}
      query={accounts}
      loadError={t('companyChart.loadError')}
      empty={t('companyChart.empty')}
      isEmpty={(data) => data.items.length === 0}
    >
      {(data) => (
        <Card>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{t('companyChart.code')}</TableHead>
                  <TableHead scope="col">{t('companyChart.name')}</TableHead>
                  <TableHead scope="col">{t('companyChart.type')}</TableHead>
                  <TableHead scope="col">{t('companyChart.napCode')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((account) => (
                  <TableRow key={account.id}>
                    <TableCell className="font-mono">{account.code}</TableCell>
                    <TableCell className="whitespace-normal">{account.name}</TableCell>
                    <TableCell>{t(`chartAccount.types.${account.accountType}`)}</TableCell>
                    <TableCell className="font-mono">{account.napAccountCode ?? t('companyChart.noNapCode')}</TableCell>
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
