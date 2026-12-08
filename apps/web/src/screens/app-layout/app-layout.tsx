import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useRouter } from '@tanstack/react-router';
import { useCompany } from '../../services/companies';
import { useCompanyId } from '../../helpers/use-company-id';
import { currentWorkspace, useMe } from '../../services/workspaces';
import { CompanySwitch } from '../../fragments/company-switch/company-switch';
import { useKeepApiAwake } from '../../services/keep-api-awake';
import { CompanyNav } from '../../fragments/company-nav/company-nav';
import { Logo } from '../../components/logo';
import { UserMenu } from './user-menu';
import { useScrollToAnchor } from './use-scroll-to-anchor';
import { t } from '../../i18n/t';

// The frame of every screen after login: the top part and the screen under it. The look is the one of the prototype
// (A1-tablo.png, A2-mesecat--prazna-firma.png): no bar and no line, only white pills straight on the grey canvas.
// INV-109 К20: on a wide screen one row, left to right: the logo (a link to the dashboard, К18), the switcher of the
// firm (INV-90), the menu of the firm in the middle (only on a screen of a firm: its points are of one firm) and the
// avatar on the right, whose menu holds „Кантора: {име}“ (К21). Nothing else: no „?“, bell or theme.
// К22: up to 980px in rows, as the prototype's header: the logo and the avatar, under them the switcher, under it the
// menu as one strip that slides sideways. К19: under 768px the menu is only „Меню“, next to the switcher.
// The order of the elements is the one of the wide row (and of Tab); the rows of a narrow window come from `order`, and
// the switcher and the menu share one box there, so every row is one gap apart (on a wide screen the box is `contents`).
export function AppLayout() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // INV-221: while the user is in the platform the api does not fall asleep.
  useKeepApiAwake();
  const me = useMe();
  const workspace = currentWorkspace(me.data);
  const companyId = useCompanyId();
  useScrollToAnchor();

  function toLogin(): void {
    // The data of this user does not stay for the next login in this browser.
    queryClient.clear();
    router.history.push('/login');
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header>
        <div className="mx-auto flex max-w-content flex-wrap items-center gap-3 px-4 pt-4 pb-1">
          <Logo asChild className="order-1 wide:order-none">
            <Link to="/">{t('appLayout.product')}</Link>
          </Logo>
          <div className="order-3 flex min-w-0 basis-full flex-wrap items-center gap-3 wide:contents">
            <div className="flex min-w-0 max-md:flex-1 md:basis-full wide:basis-auto">
              <CompanySwitch />
            </div>
            {companyId !== undefined && (
              <div className="flex min-w-0 md:basis-full wide:flex-1 wide:basis-0 wide:justify-center">
                <CompanyMenu companyId={companyId} />
              </div>
            )}
          </div>
          <div className="order-2 ml-auto flex items-center wide:order-none">
            <UserMenu name={me.data?.fullName} workspaceName={workspace?.name} onLoggedOut={toLogin} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-content px-4 pt-7 pb-16">
        <Outlet />
      </main>
    </div>
  );
}

// The menu of the firm of the address, with the name of the firm under the title of its panels (More-oshte.png).
function CompanyMenu({ companyId }: { readonly companyId: string }) {
  const company = useCompany(companyId);
  return <CompanyNav companyId={companyId} companyName={company.data?.name} />;
}
