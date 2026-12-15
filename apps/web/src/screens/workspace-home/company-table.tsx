import { useNavigate } from '@tanstack/react-router';
import type { CompanyListItem } from '../../services/companies';
import { Button } from '../../components/button';
import { Card } from '../../components/card';
import { FirmDot } from '../../components/firm-dot';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '../../components/table';
import { VirtualTableBody } from '../../components/virtual-table-body';
import { t } from '../../i18n/t';

interface CompanyTableProps {
  readonly companies: readonly CompanyListItem[];
}

// The people with an access to a company: a round initial each, overlapping, all the names for a screen reader and on
// hover (the prototype's Faces).
function People({ names }: { readonly names: readonly string[] }) {
  return (
    <span className="flex -space-x-1.5" title={names.join(', ')}>
      <span className="sr-only">{names.join(', ')}</span>
      {names.map((name, index) => (
        <span
          key={`${index}-${name}`}
          aria-hidden="true"
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary-text ring-2 ring-card"
        >
          {name.charAt(0)}
        </span>
      ))}
    </span>
  );
}

// The companies of the workspace the user sees, on its start screen: a table in a white card, the name, the ЕИК, the
// city and the people with an access to it (those the user may see), with „Отвори“ at the end. A click anywhere on the row opens the company (its „Продажби“) too. The list is virtual: only
// the rows near the window are in the page. A phone too narrow for it scrolls the table, not the page.
export function CompanyTable({ companies }: CompanyTableProps) {
  const navigate = useNavigate();
  const open = (companyId: string) => void navigate({ to: '/c/$companyId/sales', params: { companyId } });
  return (
    <Card className="px-card">
      <Table aria-label={t('companies.listLabel')}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>{t('companies.firm')}</TableHead>
            <TableHead>{t('companies.eikColumn')}</TableHead>
            <TableHead>{t('companies.cityColumn')}</TableHead>
            <TableHead>{t('companies.peopleColumn')}</TableHead>
            <TableHead>
              <span className="sr-only">{t('companies.open')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <VirtualTableBody
          items={companies}
          rowKey={(c) => c.id}
          columns={5}
          renderRow={(c, row) => (
            <TableRow {...row} className="cursor-pointer" onClick={() => open(c.id)}>
              <TableCell className="whitespace-normal">
                <span className="flex items-center gap-2.5 font-semibold wrap-break-word">
                  <FirmDot name={c.name} />
                  {c.name}
                </span>
              </TableCell>
              <TableCell className="font-mono text-sm">{c.eik}</TableCell>
              <TableCell className="text-sm">{c.city ?? ''}</TableCell>
              <TableCell>
                <People names={c.people.map((p) => p.fullName)} />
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
