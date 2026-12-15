/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. Variant A „Пространство отляво“: a sidebar owns the workspace. At its top the switcher of the
// workspaces (own and invited), under it the companies of the chosen one, at the bottom „Хора и достъп“ and the user.
// Access is a table: people × companies, with „Всички фирми“ as its own column. Login and registration are two tabs of
// one card beside a dark panel.
import { useEffect, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Users,
} from "lucide-react";
import { Button } from "../../components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/card";
import { Checkbox } from "../../components/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../../components/dropdown-menu";
import { FirmDot } from "../../components/firm-dot";
import { Input } from "../../components/input";
import { Label } from "../../components/label";
import { Logo } from "../../components/logo";
import { PageHeader } from "../../components/page-header";
import { Segmented } from "../../components/segmented";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../../components/sheet";
import { Badge } from "../../components/badge";
import { cn } from "../../components/utils";
import {
  EIK_HINT,
  actions,
  canManage,
  companiesOf,
  hasAccess,
  invitationsOf,
  lookupEik,
  membersOf,
  membership,
  peopleWithAccess,
  scopeText,
  startWorkspace,
  userById,
  visibleCompanies,
  workspaceById,
  workspacesOf,
  useWorld,
  type Scope,
} from "./prototype-store";
import { usePrototypeNav, type Nav } from "./use-prototype-nav";
import { pendingInvitationFor } from "./invitation-for";

// The sections of an open company: the screens of today, which move into the frame of A.
const SECTIONS = [
  { id: "sales", label: "Продажби", hint: "Фактурите за продажба" },
  { id: "counterparties", label: "Контрагенти", hint: "Клиенти и доставчици" },
  { id: "products", label: "Продукти и услуги", hint: "Какво продава фирмата" },
  { id: "data", label: "Данни на фирмата", hint: "Име, ЕИК, ДДС и адрес" },
  {
    id: "bank-accounts",
    label: "Банкови сметки",
    hint: "Сметките във фактурите",
  },
  { id: "numbering", label: "Номерация", hint: "Началните номера" },
] as const;

// Where the sections of an open company stand: nested under it in the sidebar (A) or as tabs over the screen (A2).
type SectionsAt = "side" | "top" | "grown";

// The finished product (CLAUDE.md „What Invoicely is“): every area as a section of a company, in groups. „on“ are the
// screens of today; the others come with later sectors.
const GROUPS: readonly { id: string; label: string; items: readonly { id: string; label: string; on?: boolean }[] }[] = [
  { id: "sales", label: "Продажби", items: [{ id: "sales", label: "Фактури за продажба", on: true }, { id: "counterparties", label: "Контрагенти", on: true }, { id: "products", label: "Продукти и услуги", on: true }] },
  { id: "expenses", label: "Разходи", items: [{ id: "expenses", label: "Разходи" }, { id: "e-invoices", label: "Получени е-фактури" }] },
  { id: "money", label: "Пари", items: [{ id: "bank", label: "Банка и каса" }, { id: "payments", label: "Задължения и плащания" }, { id: "deadlines", label: "Календар на сроковете" }] },
  { id: "tax", label: "Данъци", items: [{ id: "vat", label: "ДДС" }, { id: "vies", label: "VIES и Интрастат" }, { id: "company-tax", label: "Данъци на фирмата" }, { id: "filings", label: "Подадено в институциите" }] },
  { id: "books", label: "Счетоводство", items: [{ id: "posting", label: "Осчетоводяване" }, { id: "accounts", label: "Сметкоплан" }, { id: "reports", label: "Отчети" }, { id: "closing", label: "Приключване" }, { id: "saft", label: "SAF-T" }] },
  { id: "staff", label: "Хора и договори", items: [{ id: "payroll", label: "Служители и заплати" }, { id: "contracts", label: "Договори" }] },
  { id: "assets", label: "Активи и склад", items: [{ id: "assets", label: "Дълготрайни активи" }, { id: "warehouse", label: "Склад" }] },
  { id: "company", label: "Фирмата", items: [{ id: "data", label: "Данни на фирмата", on: true }, { id: "bank-accounts", label: "Банкови сметки", on: true }, { id: "numbering", label: "Номерация", on: true }] },
];

function sectionLabel(id: string): string | undefined {
  return SECTIONS.find((s) => s.id === id)?.label ?? GROUPS.flatMap((g) => g.items).find((i) => i.id === id)?.label;
}

// The sections of the open company, nested under it in the sidebar. Today a flat list; grown, the groups of the finished
// product, each folding, the one of the open section open.
function CompanySectionsA({ grown, current, onSection }: { readonly grown: boolean; readonly current: string; readonly onSection: (id: string) => void }) {
  const currentGroup = GROUPS.find((g) => g.items.some((i) => i.id === current))?.id;
  const [open, setOpen] = useState<readonly string[]>(currentGroup === undefined ? [] : [currentGroup]);
  const item = (id: string, label: string, on: boolean) => (
    <button
      key={id}
      type="button"
      onClick={() => onSection(id)}
      className={cn(
        "flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-secondary",
        current === id ? "bg-primary-soft font-semibold text-primary-text" : "text-muted-foreground",
      )}
    >
      {label}
      {!on && <span className="text-2xs text-muted-foreground/70">по-късно</span>}
    </button>
  );
  if (!grown) {
    return <div className="ml-4 flex flex-col gap-0.5 border-l pl-2">{SECTIONS.map((s) => item(s.id, s.label, true))}</div>;
  }
  return (
    <div className="ml-4 flex flex-col gap-0.5 border-l pl-2">
      {GROUPS.map((g) => {
        const isOpen = open.includes(g.id) || g.id === currentGroup;
        return (
          <div key={g.id} className="flex flex-col gap-0.5">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? open.filter((x) => x !== g.id) : [...open, g.id])}
              className="flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm font-semibold hover:bg-secondary"
            >
              {g.label}
              <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
            </button>
            {isOpen && <div className="ml-2 flex flex-col gap-0.5">{g.items.map((i) => item(i.id, i.label, i.on === true))}</div>}
          </div>
        );
      })}
    </div>
  );
}

// The screen of a section of an open company, from another prototype that lives in this frame (null: the placeholder).
export type RenderSection = (companyId: string, section: string) => ReactNode;

export function VariantA({
  sectionsAt = "side",
  renderSection,
}: {
  readonly sectionsAt?: SectionsAt;
  readonly renderSection?: RenderSection;
}) {
  const nav = usePrototypeNav();
  if (
    nav.screen === "login" ||
    nav.screen === "register" ||
    nav.screen === "invite"
  )
    return <GuestA nav={nav} />;
  return <ShellA nav={nav} sectionsAt={sectionsAt} renderSection={renderSection} />;
}

// --- Before the login ---------------------------------------------------------------------------------------------

function GuestA({ nav }: { readonly nav: Nav }) {
  const world = useWorld();
  const me = userById(world, nav.persona);
  const invitation =
    nav.screen === "invite"
      ? pendingInvitationFor(world, nav.persona)
      : undefined;
  const tab =
    nav.screen === "register" || invitation !== undefined
      ? "register"
      : "login";
  const [email, setEmail] = useState(me?.email ?? "");

  function enter(): void {
    let ws: string | undefined;
    if (invitation !== undefined)
      ws = actions.acceptInvitation(invitation.id, nav.persona);
    if (tab === "register") actions.register(nav.persona);
    nav.go({
      screen: "home",
      ws: ws ?? startWorkspace(world, nav.persona) ?? `w-${nav.persona}`,
      company: "",
    });
  }

  return (
    <div className="grid min-h-screen bg-canvas md:grid-cols-[1fr_1.1fr]">
      <div className="hidden flex-col justify-between bg-inverse p-10 text-inverse-foreground md:flex">
        <Logo className="w-fit">Invoicely</Logo>
        <div className="flex flex-col gap-4">
          <p className="font-display text-4xl font-bold leading-tight">
            Всичките ти фирми. Едно място. Всеки вижда своето.
          </p>
          <p className="text-inverse-foreground/70">
            Собственик, счетоводител или кантора: всеки има свое пространство и
            кани хората в него.
          </p>
        </div>
        <p className="text-xs text-inverse-foreground/60">
          Прототип · вариант A
        </p>
      </div>
      <div className="flex items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            {invitation !== undefined ? (
              <InvitationSummaryA invitationId={invitation.id} />
            ) : (
              <Segmented
                variant="tabs"
                wide
                label="Вход или регистрация"
                value={tab}
                onValueChange={(v) => nav.go({ screen: v })}
                options={[
                  { value: "login", label: "Вход" },
                  { value: "register", label: "Нов профил" },
                ]}
              />
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {tab === "register" && (
              <Field label="Име и фамилия" defaultValue={me?.name ?? ""} />
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="a-email">Имейл</Label>
              <Input
                id="a-email"
                value={invitation?.email ?? email}
                readOnly={invitation !== undefined}
                onChange={(e) => setEmail(e.target.value)}
              />
              {invitation !== undefined && (
                <p className="text-xs text-muted-foreground">
                  Поканата е за този имейл.
                </p>
              )}
            </div>
            <Field label="Парола" type="password" defaultValue="••••••••" />
            <Button onClick={enter}>
              {invitation !== undefined
                ? "Приеми поканата"
                : tab === "login"
                  ? "Влез"
                  : "Създай профил"}
            </Button>
            {invitation !== undefined && (
              <p className="text-center text-sm text-muted-foreground">
                Имаш профил?{" "}
                <span className="font-semibold text-foreground underline">
                  Влез и приеми
                </span>
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function InvitationSummaryA({
  invitationId,
}: {
  readonly invitationId: string;
}) {
  const world = useWorld();
  const inv = world.invitations.find((i) => i.id === invitationId);
  if (inv === undefined) return null;
  const by = userById(world, inv.byUserId);
  const ws = workspaceById(world, inv.workspaceId);
  return (
    <div className="flex flex-col gap-2">
      <Badge variant="warning">Покана</Badge>
      <CardTitle>
        <h1>
          {by?.name} те кани в „{ws?.name}“
        </h1>
      </CardTitle>
      <CardDescription>
        Достъп до: {scopeText(world, inv.scope)}
      </CardDescription>
    </div>
  );
}

function Field({
  label,
  ...props
}: { readonly label: string } & React.ComponentProps<"input">) {
  const id = `a-${label}`;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
    </div>
  );
}

// --- After the login: the sidebar and the main area -------------------------------------------------------------

function ShellA({
  nav,
  sectionsAt,
  renderSection,
}: {
  readonly nav: Nav;
  readonly sectionsAt: SectionsAt;
  readonly renderSection: RenderSection | undefined;
}) {
  const world = useWorld();
  const me = userById(world, nav.persona);
  const workspaces = workspacesOf(world, nav.persona);
  const wsId = nav.ws ?? startWorkspace(world, nav.persona);
  const ws = workspaceById(world, wsId);
  const manage = ws !== undefined && canManage(world, ws.id, nav.persona);
  const companies =
    ws === undefined ? [] : visibleCompanies(world, ws.id, nav.persona);
  const [q, setQ] = useState("");
  const shown = companies.filter(
    (c) => c.name.toLowerCase().includes(q.toLowerCase()) || c.eik.includes(q),
  );

  const [menuOpen, setMenuOpen] = useState(false);
  // On a phone the sidebar is a panel behind „Меню“; any move closes it.
  useEffect(() => setMenuOpen(false), [nav.screen, nav.ws, nav.company, nav.section]);
  const openCompany = world.companies.find((c) => c.id === nav.company);
  const sidebar = (
    <>
        <Logo compact className="w-fit bg-canvas">
          Invoicely
        </Logo>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-xl bg-secondary px-3 py-2.5 text-left hover:bg-chip"
            >
              <span className="flex size-8 items-center justify-center rounded-lg bg-inverse font-display font-bold text-inverse-foreground">
                {ws?.name.charAt(0)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">
                  {ws?.name ?? "Няма пространство"}
                </span>
                <span className="text-xs text-muted-foreground">
                  {ws?.ownUserId === nav.persona
                    ? "Твоето пространство"
                    : "Поканен си"}{" "}
                  · {companies.length} фирми
                </span>
              </span>
              <ChevronsUpDown className="size-4 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>Пространства</DropdownMenuLabel>
            {workspaces.map((x) => (
              <DropdownMenuItem
                key={x.id}
                onSelect={() =>
                  nav.go({ ws: x.id, company: "", screen: "home" })
                }
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{x.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {x.ownUserId === nav.persona
                      ? "твоето"
                      : `на ${userById(world, x.ownUserId)?.name ?? ""}`}{" "}
                    · {visibleCompanies(world, x.id, nav.persona).length} фирми
                  </span>
                </span>
                {x.id === ws?.id && <Check className="size-4" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold tracking-label text-muted-foreground uppercase">
              Фирми
            </span>
            {manage && (
              <button
                type="button"
                aria-label="Добави фирма"
                className="rounded-md p-1 hover:bg-secondary"
                onClick={() => nav.go({ screen: "company-new", company: "" })}
              >
                <Plus className="size-4" />
              </button>
            )}
          </div>
          {companies.length > 6 && (
            <div className="flex items-center gap-2 rounded-md bg-secondary px-2.5">
              <Search className="size-3.5 text-muted-foreground" />
              <input
                className="h-8 w-full bg-transparent text-sm outline-none"
                placeholder="Търси по име или ЕИК"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          )}
          <nav className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
            {shown.map((c) => (
              <div key={c.id} className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    nav.go({
                      screen: "company",
                      company: c.id,
                      section: "sales",
                    })
                  }
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-secondary",
                    nav.screen === "company" &&
                      nav.company === c.id &&
                      "bg-secondary font-semibold",
                  )}
                >
                  <FirmDot name={c.name} />
                  <span className="truncate">{c.name}</span>
                </button>
                {sectionsAt !== "top" &&
                  nav.screen === "company" &&
                  nav.company === c.id && (
                    <CompanySectionsA
                      grown={sectionsAt === "grown"}
                      current={nav.section}
                      onSection={(section) => nav.go({ section })}
                    />
                  )}
              </div>
            ))}
            {companies.length === 0 && (
              <p className="px-2.5 text-sm text-muted-foreground">
                Още няма фирми.
              </p>
            )}
          </nav>
        </div>

        <div className="flex flex-col gap-0.5 border-t pt-3">
          {manage && (
            <>
              <SideLink
                icon={Users}
                active={nav.screen === "people"}
                onClick={() => nav.go({ screen: "people", company: "" })}
              >
                Хора и достъп
              </SideLink>
              <SideLink
                icon={Settings}
                active={nav.screen === "workspace"}
                onClick={() => nav.go({ screen: "workspace", company: "" })}
              >
                Пространството
              </SideLink>
            </>
          )}
          <div className="mt-2 flex items-center gap-2.5 px-2.5">
            <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft font-display font-bold text-primary-text">
              {me?.name.charAt(0)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-semibold">{me?.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {me?.email}
              </span>
            </span>
            <button
              type="button"
              aria-label="Изход"
              className="rounded-md p-1 hover:bg-secondary"
              onClick={() => nav.go({ screen: "login", ws: "", company: "" })}
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-canvas max-md:flex-col">
      <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col gap-4 bg-card p-4 md:flex">
        {sidebar}
      </aside>
      <header className="sticky top-0 z-10 flex items-center gap-2 bg-canvas/95 px-4 py-3 backdrop-blur md:hidden">
        <button type="button" onClick={() => setMenuOpen(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-card py-2 pr-4 pl-3 text-left">
          <Menu className="size-4 shrink-0" />
          {openCompany !== undefined && <FirmDot name={openCompany.name} />}
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-sm font-semibold">{openCompany?.name ?? ws?.name}</span>
            {openCompany !== undefined && <span className="truncate text-xs text-muted-foreground">{ws?.name}</span>}
          </span>
        </button>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft font-display font-bold text-primary-text">{me?.name.charAt(0)}</span>
      </header>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent className="gap-4 p-4">
          <SheetTitle className="sr-only">Меню</SheetTitle>
          {sidebar}
        </SheetContent>
      </Sheet>

      <main className="min-w-0 flex-1 px-4 pt-4 pb-24 md:px-8 md:pt-8">
        {ws === undefined ? null : nav.screen === "people" && manage ? (
          <PeopleA wsId={ws.id} me={nav.persona} />
        ) : nav.screen === "workspace" && manage ? (
          <WorkspaceA wsId={ws.id} />
        ) : nav.screen === "company-new" && manage ? (
          <CompanyNewA
            wsId={ws.id}
            onDone={(id) => nav.go({ screen: "company", company: id })}
          />
        ) : nav.screen === "company" && nav.company !== undefined ? (
          <CompanyA
            companyId={nav.company}
            me={nav.persona}
            section={nav.section}
            tabs={sectionsAt === "top"}
            onSection={(section) => nav.go({ section })}
            renderSection={renderSection}
          />
        ) : companies.length === 0 ? (
          <EmptyA
            manage={manage}
            wsId={ws.id}
            onDone={(id) => nav.go({ screen: "company", company: id })}
          />
        ) : (
          <OverviewA
            wsId={ws.id}
            me={nav.persona}
            onOpen={(id) => nav.go({ screen: "company", company: id })}
          />
        )}
      </main>
    </div>
  );
}

function SideLink({
  icon: Icon,
  active,
  onClick,
  children,
}: {
  readonly icon: typeof Users;
  readonly active: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-secondary",
        active && "bg-secondary font-semibold",
      )}
    >
      <Icon className="size-4" />
      {children}
    </button>
  );
}

function OverviewA({
  wsId,
  me,
  onOpen,
}: {
  readonly wsId: string;
  readonly me: string;
  readonly onOpen: (id: string) => void;
}) {
  const world = useWorld();
  const ws = workspaceById(world, wsId);
  const companies = visibleCompanies(world, wsId, me);
  const m = membership(world, wsId, me);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={ws?.name}
        description={
          m?.scope === "all"
            ? `${companies.length} фирми · виждаш всички`
            : `Виждаш ${companies.length} от фирмите на пространството`
        }
      />
      <div className="overflow-hidden rounded-3xl bg-card">
        <table className="w-full text-left">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-card py-3 font-medium">Фирма</th>
              <th className="py-3 font-medium">ЕИК</th>
              <th className="py-3 font-medium">Град</th>
              <th className="px-card py-3 font-medium">Хора с достъп</th>
            </tr>
          </thead>
          <tbody>
            {companies.map((c) => (
              <tr
                key={c.id}
                className="cursor-pointer border-b last:border-0 hover:bg-secondary"
                onClick={() => onOpen(c.id)}
              >
                <td className="px-card py-3.5">
                  <span className="flex items-center gap-2.5 font-semibold">
                    <FirmDot name={c.name} />
                    {c.name}
                  </span>
                </td>
                <td className="py-3.5 font-mono text-sm">{c.eik}</td>
                <td className="py-3.5 text-sm">{c.city}</td>
                <td className="px-card py-3.5">
                  <Faces
                    names={peopleWithAccess(world, c.id).map(
                      (p) => p.user.name,
                    )}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Faces({ names }: { readonly names: readonly string[] }) {
  return (
    <span className="flex -space-x-1.5" title={names.join(", ")}>
      {names.map((n) => (
        <span
          key={n}
          className="flex size-7 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary-text ring-2 ring-card"
        >
          {n.charAt(0)}
        </span>
      ))}
    </span>
  );
}

function CompanyA({
  companyId,
  me,
  section,
  tabs,
  onSection,
  renderSection,
}: {
  readonly companyId: string;
  readonly me: string;
  readonly section: string;
  readonly tabs: boolean;
  readonly onSection: (id: string) => void;
  readonly renderSection: RenderSection | undefined;
}) {
  const world = useWorld();
  const c = world.companies.find((x) => x.id === companyId);
  if (c === undefined) return null;
  const custom = renderSection?.(c.id, section);
  if (custom !== null && custom !== undefined) return custom;
  const people = peopleWithAccess(world, c.id);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={
          tabs
            ? c.name
            : (sectionLabel(section) ?? c.name)
        }
        description={
          tabs ? `ЕИК ${c.eik} · ${c.city}` : `${c.name} · ЕИК ${c.eik}`
        }
      />
      {tabs && (
        <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:w-fit md:flex-wrap md:rounded-full md:bg-card md:p-1">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSection(s.id)}
              className={cn(
                "h-9 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold",
                section === s.id
                  ? "bg-inverse text-inverse-foreground"
                  : "hover:bg-secondary max-md:bg-card",
              )}
            >
              {s.label}
            </button>
          ))}
        </nav>
      )}
      <Card variant="dashed">
        <CardContent className="py-10 text-center text-muted-foreground">
          {SECTIONS.some((s) => s.id === section)
            ? `Тук е екранът „${sectionLabel(section) ?? ""}“ от днес, в рамката на A.`
            : `„${sectionLabel(section) ?? ""}“ идва с по-късен сектор.`}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Достъп до фирмата</CardTitle>
          <CardDescription>
            {canManage(world, c.workspaceId, me)
              ? "Променя се от „Хора и достъп“."
              : "Хората, които работят с тази фирма."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {people.map((p) => (
            <Badge key={p.user.id} variant="outline">
              {p.user.name}
            </Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// The access table: a row per person (and per pending invitation), a column per company.
function PeopleA({ wsId, me }: { readonly wsId: string; readonly me: string }) {
  const world = useWorld();
  const companies = companiesOf(world, wsId);
  const members = membersOf(world, wsId);
  const invitations = invitationsOf(world, wsId);
  const [inviting, setInviting] = useState(false);

  function toggle(userId: string, scope: Scope, companyId: string): void {
    const current = scope === "all" ? companies.map((c) => c.id) : scope;
    const next = current.includes(companyId)
      ? current.filter((id) => id !== companyId)
      : [...current, companyId];
    actions.setScope(wsId, userId, next);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Хора и достъп"
        description="Кой с кои фирми работи. „Всички фирми“ включва и бъдещите и дава право да кани и да добавя фирми."
        actions={
          <Button onClick={() => setInviting(true)}>
            <Plus /> Покани
          </Button>
        }
      />
      <div className="overflow-x-auto rounded-3xl bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b align-bottom">
              <th className="sticky left-0 min-w-56 bg-card px-card py-3 font-medium text-muted-foreground">
                Човек
              </th>
              <th className="px-3 py-3 text-center font-semibold">
                Всички фирми
              </th>
              {companies.map((c) => (
                <th key={c.id} className="px-2 py-3">
                  <span className="flex w-20 flex-col items-center gap-1 text-center text-xs font-medium">
                    <FirmDot name={c.name} />
                    {c.name}
                  </span>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const u = userById(world, m.userId);
              const isLastAll =
                m.scope === "all" &&
                members.filter((x) => x.scope === "all").length === 1;
              return (
                <tr key={m.userId} className="border-b">
                  <td className="sticky left-0 bg-card px-card py-3">
                    <span className="flex flex-col">
                      <span className="font-semibold">
                        {u?.name}{" "}
                        {m.userId === me && (
                          <span className="font-normal text-muted-foreground">
                            (ти)
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {u?.email}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 text-center">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={m.scope === "all"}
                      disabled={isLastAll}
                      title={
                        isLastAll
                          ? "Някой трябва да управлява пространството"
                          : undefined
                      }
                      onChange={() =>
                        actions.setScope(
                          wsId,
                          m.userId,
                          m.scope === "all" ? [] : "all",
                        )
                      }
                    />
                  </td>
                  {companies.map((c) => (
                    <td key={c.id} className="px-2 text-center">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary disabled:opacity-40"
                        checked={hasAccess(m, c.id)}
                        disabled={m.scope === "all"}
                        onChange={() => toggle(m.userId, m.scope, c.id)}
                      />
                    </td>
                  ))}
                  <td className="px-card text-right">
                    {!isLastAll && m.userId !== me && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => actions.removeMember(wsId, m.userId)}
                      >
                        Премахни
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {invitations.map((i) => (
              <tr
                key={i.id}
                className="border-b bg-secondary/60 italic last:border-0"
              >
                <td className="sticky left-0 bg-secondary px-card py-3">
                  <span className="flex flex-col">
                    <span className="font-semibold">{i.email}</span>
                    <span className="text-xs text-muted-foreground">
                      Покана, важи до {i.validUntil}
                    </span>
                  </span>
                </td>
                <td className="text-center">{i.scope === "all" ? "✓" : ""}</td>
                {companies.map((c) => (
                  <td key={c.id} className="text-center">
                    {i.scope !== "all" && i.scope.includes(c.id) ? "✓" : ""}
                  </td>
                ))}
                <td className="px-card text-right not-italic">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => actions.cancelInvitation(i.id)}
                  >
                    Отмени
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <InviteSheetA
        wsId={wsId}
        me={me}
        open={inviting}
        onOpenChange={setInviting}
      />
    </div>
  );
}

function InviteSheetA({
  wsId,
  me,
  open,
  onOpenChange,
}: {
  readonly wsId: string;
  readonly me: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const world = useWorld();
  const companies = companiesOf(world, wsId);
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"all" | "some">("all");
  const [chosen, setChosen] = useState<string[]>([]);
  const [sent, setSent] = useState<string | null>(null);

  function send(): void {
    actions.invite(wsId, email, mode === "all" ? "all" : chosen, me);
    setSent(email);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setSent(null);
          setEmail("");
          setChosen([]);
        }
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Покани човек</SheetTitle>
          <SheetDescription>
            Получава линк по имейл. Ако няма профил, го създава от линка.
          </SheetDescription>
        </SheetHeader>
        {sent !== null ? (
          <div className="flex flex-col gap-3">
            <p>
              Поканата за <b>{sent}</b> е изпратена.
            </p>
            <Input
              readOnly
              value={`https://app.invoicely.bg/invitations/${btoa(sent).slice(0, 12)}`}
            />
            <p className="text-xs text-muted-foreground">
              Можеш да копираш линка и да го пратиш сам.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field
              label="Имейл"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ime@firma.bg"
            />
            <div className="flex flex-col gap-2">
              <Label>Достъп</Label>
              <Segmented
                wide
                label="Достъп"
                value={mode}
                onValueChange={setMode}
                options={[
                  { value: "all", label: "Всички фирми" },
                  { value: "some", label: "Избрани фирми" },
                ]}
              />
              <p className="text-xs text-muted-foreground">
                {mode === "all"
                  ? "Вижда всички фирми, и бъдещите. Може да кани и да добавя фирми."
                  : "Работи само в избраните фирми. Не управлява пространството."}
              </p>
            </div>
            {mode === "some" && (
              <div className="flex flex-col gap-2 rounded-xl bg-secondary p-3">
                {companies.map((c) => (
                  <Checkbox
                    key={c.id}
                    label={c.name}
                    checked={chosen.includes(c.id)}
                    onChange={() =>
                      setChosen(
                        chosen.includes(c.id)
                          ? chosen.filter((x) => x !== c.id)
                          : [...chosen, c.id],
                      )
                    }
                  />
                ))}
              </div>
            )}
            <Button
              disabled={
                email === "" || (mode === "some" && chosen.length === 0)
              }
              onClick={send}
            >
              Покани
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function WorkspaceA({ wsId }: { readonly wsId: string }) {
  const world = useWorld();
  const ws = workspaceById(world, wsId);
  const [name, setName] = useState(ws?.name ?? "");
  return (
    <div className="flex max-w-narrow flex-col gap-6">
      <PageHeader
        title="Пространството"
        description="Името се вижда от всички, които са в него."
      />
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Field
            label="Име"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            className="self-start"
            onClick={() => actions.renameWorkspace(wsId, name)}
          >
            Запиши
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function EikForm({
  wsId,
  onDone,
}: {
  readonly wsId: string;
  readonly onDone: (id: string) => void;
}) {
  const [eik, setEik] = useState("");
  const [found, setFound] = useState<
    { name: string; city: string } | "not-found" | "invalid" | null
  >(null);
  const [name, setName] = useState("");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="a-eik">ЕИК</Label>
          <Input
            id="a-eik"
            className="font-mono"
            value={eik}
            onChange={(e) => setEik(e.target.value)}
            placeholder="9 или 13 цифри"
          />
        </div>
        <Button variant="outline" onClick={() => setFound(lookupEik(eik))}>
          Намери
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{EIK_HINT}</p>
      {found === "invalid" && (
        <p className="text-sm text-destructive">ЕИК е 9 или 13 цифри.</p>
      )}
      {found !== null && found !== "invalid" && (
        <div className="flex flex-col gap-3 rounded-xl bg-secondary p-4">
          {found === "not-found" ? (
            <>
              <p className="text-sm">
                Не е намерена във VIES и Търговския регистър. Въведи данните на
                ръка.
              </p>
              <Field
                label="Име на фирмата"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </>
          ) : (
            <p>
              <b>{found.name}</b> · {found.city}
            </p>
          )}
          <Button
            className="self-start"
            onClick={() =>
              onDone(
                found === "not-found"
                  ? actions.addCompany(
                      wsId,
                      name === "" ? "Нова фирма ЕООД" : name,
                      eik,
                      "",
                    )
                  : actions.addCompany(wsId, found.name, eik, found.city),
              )
            }
          >
            Добави фирмата
          </Button>
        </div>
      )}
    </div>
  );
}

function CompanyNewA({
  wsId,
  onDone,
}: {
  readonly wsId: string;
  readonly onDone: (id: string) => void;
}) {
  return (
    <div className="flex max-w-narrow flex-col gap-6">
      <PageHeader
        title="Нова фирма"
        description="Данните идват от VIES или от Търговския регистър по ЕИК."
      />
      <Card>
        <CardContent>
          <EikForm wsId={wsId} onDone={onDone} />
        </CardContent>
      </Card>
    </div>
  );
}

function EmptyA({
  manage,
  wsId,
  onDone,
}: {
  readonly manage: boolean;
  readonly wsId: string;
  readonly onDone: (id: string) => void;
}) {
  if (!manage) {
    return (
      <Card variant="dashed" className="max-w-narrow">
        <CardContent className="py-10 text-center text-muted-foreground">
          Тук още нямаш достъп до фирми.
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="flex max-w-narrow flex-col gap-6">
      <PageHeader
        title="Добави първата си фирма"
        description="Въведи ЕИК. Името и адресът идват от VIES."
      />
      <Card variant="brand">
        <CardContent>
          <EikForm wsId={wsId} onDone={onDone} />
        </CardContent>
      </Card>
    </div>
  );
}
