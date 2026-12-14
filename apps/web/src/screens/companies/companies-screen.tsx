import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useCompanies } from '../../services/companies';
import { useCurrentWorkspace } from '../../services/workspaces';
import { PageState } from '../../components/page-state';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { SearchField } from '../../components/search-field';
import { CompanyTable } from '../../fragments/company-list/company-table';
import { t } from '../../i18n/t';

// The search of the list, kept in the address by the route of "/", so it survives a reload.
export interface CompaniesSearch {
  readonly q?: string;
}

interface CompaniesScreenProps {
  readonly search: CompaniesSearch;
  readonly onSearchChange: (next: CompaniesSearch) => void;
}

// "/": the companies of the workspace the user has an access to, by name: the title with the search and „Добави фирма“
// on the right, then the list.
export function CompaniesScreen({ search, onSearchChange }: CompaniesScreenProps) {
  const { me, workspaceId, noWorkspace } = useCurrentWorkspace();
  const q = search.q ?? '';
  const list = useCompanies(workspaceId, q);

  function retry(): void {
    void me.refetch();
    void list.refetch();
  }

  function setQ(text: string): void {
    const trimmed = text.trim();
    onSearchChange(trimmed === '' ? {} : { q: trimmed });
  }

  // A user without a workspace yet has no companies.
  const companies = noWorkspace ? [] : list.data;

  let body;
  if (me.isError || list.isError) {
    body = <PageState kind="error" title={t('company.list.loadError')} onRetry={retry} />;
  } else if (companies === undefined) {
    body = <PageState kind="loading" />;
  } else if (companies.length === 0) {
    body = <PageState kind="empty" title={q === '' ? t('company.list.empty') : t('company.list.noMatch')} />;
  } else {
    body = <CompanyTable companies={companies} />;
  }

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        title={t('companies.title')}
        actions={
          <>
            <SearchField label={t('companies.search')} clearLabel={t('companies.clearSearch')} defaultValue={q} onSearch={setQ} />
            <Button asChild>
              <Link to="/companies/new">
                <Plus aria-hidden="true" />
                {t('companies.addCompany')}
              </Link>
            </Button>
          </>
        }
      />
      {body}
    </section>
  );
}
