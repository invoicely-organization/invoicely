import { useNavigate } from '@tanstack/react-router';
import type { CompanyListItem } from '../../services/companies';
import { Button } from '../../components/button';
import { Card } from '../../components/card';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '../../components/table';
import { VirtualTableBody } from '../../components/virtual-table-body';
import { companyHomePath } from '../company-nav/company-nav-items';
import { t } from '../../i18n/t';

interface CompanyTableProps {
  readonly companies: readonly CompanyListItem[];
  // Near the end of the loaded rows: the next page of 100 (ADR-001 §15).
  readonly onNearEnd: () => void;
}

// The companies of the workspace on „/“: a table in a white card, the name with „ЕИК 999000113“ under it and „Отвори“
// at the end. A click anywhere on the row opens the company too. The list is virtual: only the rows near the window are
// in the page.
export function CompanyTable({ companies, onNearEnd }: CompanyTableProps) {
  const navigate = useNavigate();
  const open = (companyId: string) => void navigate({ href: companyHomePath(companyId) });
  return (
    <Card className="px-card">
      <Table aria-label={t('companies.listLabel')}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>{t('companies.firm')}</TableHead>
            <TableHead>
              <span className="sr-only">{t('companies.open')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <VirtualTableBody
          items={companies}
          rowKey={(c) => c.id}
          columns={2}
          onNearEnd={onNearEnd}
          renderRow={(c, row) => (
            <TableRow {...row} className="cursor-pointer" onClick={() => open(c.id)}>
              <TableCell className="whitespace-normal">
                <div className="font-semibold wrap-break-word">{c.name}</div>
                <div className="font-mono text-xs text-muted-foreground">{t('companies.eik', { eik: c.eik })}</div>
              </TableCell>
              <TableCell className="text-right">
                <Button
                  type="button"
                  variant="inverse"
                  size="sm"
                  onClick={(event) => {
                    event.stopPropagation();
                    open(c.id);
                  }}
                >
                  {t('companies.open')}
                </Button>
              </TableCell>
            </TableRow>
          )}
        />
      </Table>
    </Card>
  );
}
