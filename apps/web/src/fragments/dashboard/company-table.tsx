import { Link, useNavigate } from '@tanstack/react-router';
import { CompanyStateBadge } from '../company/company-state';
import type { DashboardCompany } from '../../services/companies';
import { Button } from '../../components/button';
import { Card } from '../../components/card';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '../../components/table';
import { VirtualTableBody } from '../../components/virtual-table-body';
import { nextActionText } from './labels';
import { t } from '../../i18n/t';

// „Отвори“: the dark button to „Задачи“ of the firm; the click is its own, not also the row's.
function OpenLink({ companyId }: { readonly companyId: string }) {
  return (
    <Button asChild variant="inverse" size="sm">
      <Link to="/c/$companyId/tasks" params={{ companyId }} onClick={(event) => event.stopPropagation()}>
        {t('dashboard.open')}
      </Link>
    </Button>
  );
}

interface CompanyTableProps {
  readonly companies: readonly DashboardCompany[];
  // Near the end of the loaded rows: the next page of 100 (ADR-001 §15).
  readonly onNearEnd: () => void;
}

// „Всички фирми“ (К26; A1-tablo.png, the table of the firms): a table in a white card with the columns „Фирма“ and
// „Какво остава“; under the name „ЕИК 999000113“; in „Какво остава“ the chip of the state and the next action; at the
// end the dark „Отвори“ to „Задачи“ of the firm (INV-86 К17: in v1 the screen of a firm with its one next step). A click
// anywhere on the row does the same. The list is virtual (К13): only the rows near the window are in the page.
export function CompanyTable({ companies, onNearEnd }: CompanyTableProps) {
  const navigate = useNavigate();
  return (
    <Card className="px-card">
      <Table aria-label={t('dashboard.listLabel')}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>{t('dashboard.firm')}</TableHead>
            <TableHead>{t('dashboard.left')}</TableHead>
            <TableHead className="hidden md:table-cell">
              <span className="sr-only">{t('dashboard.open')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <VirtualTableBody
          items={companies}
          rowKey={(c) => c.companyId}
          columns={3}
          onNearEnd={onNearEnd}
          renderRow={(c, row) => (
            <TableRow
              {...row}
              className="cursor-pointer"
              onClick={() => void navigate({ to: '/c/$companyId/tasks', params: { companyId: c.companyId } })}
            >
              <TableCell className="whitespace-normal">
                <div className="font-semibold wrap-break-word">{c.companyName}</div>
                <div className="font-mono text-xs text-muted-foreground">{t('dashboard.eik', { eik: c.eik })}</div>
              </TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <CompanyStateBadge state={c.state} />
                  {c.nextAction !== null && <span className="text-sm normal-nums">{nextActionText(c.nextAction)}</span>}
                </div>
                {/* On a phone the column of „Отвори“ does not fit: the button stands under the next action. */}
                <div className="mt-2 md:hidden">
                  <OpenLink companyId={c.companyId} />
                </div>
              </TableCell>
              <TableCell className="hidden text-right md:table-cell">
                <OpenLink companyId={c.companyId} />
              </TableCell>
            </TableRow>
          )}
        />
      </Table>
    </Card>
  );
}
