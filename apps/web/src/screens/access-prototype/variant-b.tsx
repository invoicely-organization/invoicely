/* eslint-disable invoicely/no-bulgarian-text -- PROTOTYPE, throwaway: the texts stay inline. */
// PROTOTYPE, throwaway. Variant B „Групи на началната“: the frame of today (white pills on the grey canvas: logo,
// switcher of the firm, avatar). There is no switching of workspaces: „/“ lists every company the user can open, in one
// group per workspace; the group's head says whose it is and leads to its people. People are a list: each person
// with their reach as chips („Всички фирми“ or the names), changed in a dialog. Login and registration are separate
// cards, as today.
import { useState } from 'react';
import { ChevronDown, Plus, Search, Users } from 'lucide-react';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/modal';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu';
import { FirmDot } from '../../components/firm-dot';
import { Input } from '../../components/input';
import { Label } from '../../components/label';
import { Logo } from '../../components/logo';
import { PageHeader } from '../../components/page-header';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/popover';
import {
  EIK_HINT,
  actions,
  canManage,
  companiesOf,
  invitationsOf,
  lookupEik,
  membersOf,
  membership,
  peopleWithAccess,
  scopeText,
  userById,
  visibleCompanies,
  workspaceById,
  workspacesOf,
  useWorld,
  type Member,
  type Scope,
} from './prototype-store';
import { usePrototypeNav, type Nav } from './use-prototype-nav';
import { pendingInvitationFor } from './invitation-for';

export function VariantB() {
  const nav = usePrototypeNav();
  if (nav.screen === 'login' || nav.screen === 'register' || nav.screen === 'invite') {
    return (
      <div className="min-h-screen bg-canvas">
        <header className="mx-auto flex max-w-content px-4 pt-4 pb-1">
          <Logo>Invoicely</Logo>
        </header>
        <main className="mx-auto flex max-w-content justify-center px-4 pt-7 pb-24">
          {nav.screen === 'invite' ? <InviteB nav={nav} /> : <GuestB nav={nav} />}
        </main>
      </div>
    );
  }
  return <ShellB nav={nav} />;
}

function GuestB({ nav }: { readonly nav: Nav }) {
  const world = useWorld();
  const me = userById(world, nav.persona);
  const register = nav.screen === 'register';
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <h1 className="text-2xl font-extrabold tracking-tight">{register ? 'Създай профил' : 'Вход'}</h1>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {register && <FieldB label="Име и фамилия" defaultValue={me?.name ?? ''} />}
        <FieldB label="Имейл" defaultValue={me?.email ?? ''} />
        <FieldB label="Парола" type="password" defaultValue="••••••••" />
        <Button
          onClick={() => {
            if (register) actions.register(nav.persona);
            nav.go({ screen: 'home', ws: '', company: '' });
          }}
        >
          {register ? 'Създай профил' : 'Влез'}
        </Button>
        <Button variant="link" className="self-center px-0" onClick={() => nav.go({ screen: register ? 'login' : 'register' })}>
          {register ? 'Имам профил' : 'Създай профил'}
        </Button>
      </CardContent>
    </Card>
  );
}

function InviteB({ nav }: { readonly nav: Nav }) {
  const world = useWorld();
  const inv = pendingInvitationFor(world, nav.persona);
  if (inv === undefined) return <p>Няма чакащи покани.</p>;
  const by = userById(world, inv.byUserId);
  const ws = workspaceById(world, inv.workspaceId);
  const names = inv.scope === 'all' ? companiesOf(world, inv.workspaceId).map((c) => c.name) : inv.scope.flatMap((id) => world.companies.find((c) => c.id === id)?.name ?? []);
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <h1 className="text-2xl font-extrabold tracking-tight">Покана</h1>
        <p className="text-muted-foreground">
          {by?.name} те кани да работиш в „{ws?.name}“.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 rounded-xl bg-secondary p-4">
          <span className="text-xs font-semibold text-muted-foreground">{inv.scope === 'all' ? 'ВСИЧКИ ФИРМИ, И БЪДЕЩИТЕ' : 'ФИРМИ'}</span>
          {names.map((n) => (
            <span key={n} className="flex items-center gap-2 font-semibold">
              <FirmDot name={n} /> {n}
            </span>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">Влез или създай профил с {inv.email}.</p>
        <div className="flex gap-2">
          <Button
            className="flex-1"
            onClick={() => {
              actions.acceptInvitation(inv.id, nav.persona);
              nav.go({ screen: 'home', ws: '', company: '' });
            }}
          >
            Създай профил и приеми
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              actions.acceptInvitation(inv.id, nav.persona);
              nav.go({ screen: 'home', ws: '', company: '' });
            }}
          >
            Влез
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function FieldB({ label, ...props }: { readonly label: string } & React.ComponentProps<'input'>) {
  const id = `b-${label}`;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
    </div>
  );
}

// --- After the login ---------------------------------------------------------------------------------------------

function ShellB({ nav }: { readonly nav: Nav }) {
  const world = useWorld();
  const me = userById(world, nav.persona);
  const company = world.companies.find((c) => c.id === nav.company);
  return (
    <div className="min-h-screen bg-canvas">
      <header className="mx-auto flex max-w-content flex-wrap items-center gap-3 px-4 pt-4 pb-1">
        <button type="button" onClick={() => nav.go({ screen: 'home', company: '', ws: '' })}>
          <Logo>Invoicely</Logo>
        </button>
        <CompanySwitchB nav={nav} currentName={nav.screen === 'company' ? company?.name : undefined} />
        <div className="ml-auto">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex size-10 items-center justify-center rounded-full bg-primary-soft font-display font-bold text-primary-text">
                {me?.name.charAt(0)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              <DropdownMenuLabel className="flex flex-col">
                <span className="font-semibold">{me?.name}</span>
                <span className="font-normal text-muted-foreground">{me?.email}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => nav.go({ screen: 'login', ws: '', company: '' })}>Изход</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <main className="mx-auto max-w-content px-4 pt-7 pb-24">
        {nav.screen === 'people' && nav.ws !== undefined ? (
          <PeopleB wsId={nav.ws} me={nav.persona} onBack={() => nav.go({ screen: 'home', ws: '' })} />
        ) : nav.screen === 'company-new' && nav.ws !== undefined ? (
          <CompanyNewB wsId={nav.ws} onBack={() => nav.go({ screen: 'home', ws: '' })} onDone={(id) => nav.go({ screen: 'company', company: id })} />
        ) : nav.screen === 'company' && company !== undefined ? (
          <CompanyB companyId={company.id} me={nav.persona} onPeople={() => nav.go({ screen: 'people', ws: company.workspaceId, company: '' })} />
        ) : (
          <HomeB nav={nav} />
        )}
      </main>
    </div>
  );
}

function CompanySwitchB({ nav, currentName }: { readonly nav: Nav; readonly currentName: string | undefined }) {
  const world = useWorld();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="flex h-10 items-center gap-2 rounded-full bg-card px-4 font-semibold hover:inset-shadow-line">
          {currentName !== undefined && <FirmDot name={currentName} />}
          {currentName ?? 'Избери фирма'}
          <ChevronDown className="size-4 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent label="Фирми" align="start" className="flex flex-col gap-3">
        <div className="flex items-center gap-2 rounded-md bg-secondary px-3">
          <Search className="size-4 text-muted-foreground" />
          <input className="h-9 w-full bg-transparent outline-none" placeholder="Име или ЕИК" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {workspacesOf(world, nav.persona).map((ws) => {
          const list = visibleCompanies(world, ws.id, nav.persona).filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) || c.eik.includes(q));
          if (list.length === 0) return null;
          return (
            <div key={ws.id} className="flex flex-col gap-0.5">
              <span className="px-2 text-xs font-semibold tracking-label text-muted-foreground uppercase">{ws.name}</span>
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-secondary"
                  onClick={() => {
                    setOpen(false);
                    nav.go({ screen: 'company', company: c.id });
                  }}
                >
                  <FirmDot name={c.name} /> {c.name}
                </button>
              ))}
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

function HomeB({ nav }: { readonly nav: Nav }) {
  const world = useWorld();
  const groups = workspacesOf(world, nav.persona)
    .sort((a, b) => Number(b.ownUserId === nav.persona) - Number(a.ownUserId === nav.persona))
    .map((ws) => ({ ws, companies: visibleCompanies(world, ws.id, nav.persona), manage: canManage(world, ws.id, nav.persona) }))
    // An own empty workspace of an invited person stays hidden while they have companies elsewhere.
    .filter((g, _, all) => g.companies.length > 0 || all.every((x) => x.companies.length === 0));
  const total = groups.reduce((n, g) => n + g.companies.length, 0);

  if (total === 0) {
    const own = groups[0];
    return own === undefined ? null : <FirstCompanyB wsId={own.ws.id} onDone={(id) => nav.go({ screen: 'company', company: id })} />;
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Фирми" description={`${total} фирми`} />
      {groups.map(({ ws, companies, manage }) => (
        <section key={ws.id} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="flex flex-col">
              <h2 className="font-display text-2xl font-bold">{ws.name}</h2>
              <span className="text-sm text-muted-foreground">
                {ws.ownUserId === nav.persona
                  ? 'Твоите фирми'
                  : `Покана от ${userById(world, ws.ownUserId)?.name ?? ''} · ${manage ? 'всички фирми' : 'избрани фирми'}`}
              </span>
            </div>
            {manage && (
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => nav.go({ screen: 'people', ws: ws.id })}>
                  <Users /> Хора ({membersOf(world, ws.id).length})
                </Button>
                <Button variant="outline" size="sm" onClick={() => nav.go({ screen: 'company-new', ws: ws.id })}>
                  <Plus /> Добави фирма
                </Button>
              </div>
            )}
          </div>
          <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
            {companies.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-card py-4 text-left hover:bg-secondary"
                  onClick={() => nav.go({ screen: 'company', company: c.id })}
                >
                  <FirmDot name={c.name} />
                  <span className="flex-1 font-semibold">{c.name}</span>
                  <span className="font-mono text-sm text-muted-foreground">{c.eik}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CompanyB({ companyId, me, onPeople }: { readonly companyId: string; readonly me: string; readonly onPeople: () => void }) {
  const world = useWorld();
  const c = world.companies.find((x) => x.id === companyId);
  if (c === undefined) return null;
  const ws = workspaceById(world, c.workspaceId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={c.name} description={`ЕИК ${c.eik} · ${ws?.name ?? ''}`} />
      <Card variant="dashed">
        <CardContent className="py-10 text-center text-muted-foreground">Тук е фирмата: фактури, разходи, отчети (следващите сектори).</CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        Достъп: {peopleWithAccess(world, c.id).map((p) => p.user.name).join(', ')}
        {canManage(world, c.workspaceId, me) && (
          <>
            {' · '}
            <Button variant="link" size="inline" onClick={onPeople}>
              Хора
            </Button>
          </>
        )}
      </p>
    </div>
  );
}

function ScopeChips({ scope }: { readonly scope: Scope }) {
  const world = useWorld();
  if (scope === 'all') return <Badge variant="default">Всички фирми</Badge>;
  return (
    <span className="flex flex-wrap gap-1">
      {scope.map((id) => {
        const c = world.companies.find((x) => x.id === id);
        return c === undefined ? null : (
          <Badge key={id} variant="outline">
            <FirmDot name={c.name} className="size-2" /> {c.name}
          </Badge>
        );
      })}
    </span>
  );
}

function PeopleB({ wsId, me, onBack }: { readonly wsId: string; readonly me: string; readonly onBack: () => void }) {
  const world = useWorld();
  const ws = workspaceById(world, wsId);
  const members = membersOf(world, wsId);
  const invitations = invitationsOf(world, wsId);
  const [editing, setEditing] = useState<Member | null>(null);
  const allCount = members.filter((m) => m.scope === 'all').length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={
          <a href="#" onClick={(e) => { e.preventDefault(); onBack(); }}>
            Фирми
          </a>
        }
        title="Хора"
        description={ws?.name}
      />
      <InviteCardB wsId={wsId} me={me} />
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-bold">С достъп</h2>
        <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
          {members.map((m) => {
            const u = userById(world, m.userId);
            const locked = m.scope === 'all' && allCount === 1;
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-3 px-card py-4">
                <div className="flex min-w-48 flex-col">
                  <span className="font-semibold">
                    {u?.name} {m.userId === me && <span className="font-normal text-muted-foreground">(ти)</span>}
                  </span>
                  <span className="text-sm text-muted-foreground">{u?.email}</span>
                </div>
                <div className="flex-1">
                  <ScopeChips scope={m.scope} />
                </div>
                {!locked && (
                  <Button variant="outline" size="sm" onClick={() => setEditing(m)}>
                    Промени
                  </Button>
                )}
                {!locked && m.userId !== me && (
                  <Button variant="ghost" size="sm" onClick={() => actions.removeMember(wsId, m.userId)}>
                    Премахни
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-bold">Чакащи покани</h2>
        {invitations.length === 0 ? (
          <p className="text-muted-foreground">Няма.</p>
        ) : (
          <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-card py-4">
                <div className="flex min-w-48 flex-col">
                  <span className="font-semibold">{i.email}</span>
                  <span className="text-sm text-muted-foreground">Важи до {i.validUntil}</span>
                </div>
                <div className="flex-1">
                  <ScopeChips scope={i.scope} />
                </div>
                <Button variant="ghost" size="sm" onClick={() => actions.cancelInvitation(i.id)}>
                  Отмени
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing !== null && <ScopeDialogB wsId={wsId} member={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ScopePicker({
  wsId,
  all,
  chosen,
  onAll,
  onChosen,
}: {
  readonly wsId: string;
  readonly all: boolean;
  readonly chosen: readonly string[];
  readonly onAll: (all: boolean) => void;
  readonly onChosen: (ids: string[]) => void;
}) {
  const world = useWorld();
  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2.5 font-semibold">
        <input type="radio" className="accent-primary" checked={all} onChange={() => onAll(true)} />
        Всички фирми, и бъдещите
      </label>
      <p className="ml-6 text-xs text-muted-foreground">Може да кани хора и да добавя фирми.</p>
      <label className="flex items-center gap-2.5 font-semibold">
        <input type="radio" className="accent-primary" checked={!all} onChange={() => onAll(false)} />
        Само избрани фирми
      </label>
      {!all && (
        <div className="ml-6 flex flex-wrap gap-2">
          {companiesOf(world, wsId).map((c) => {
            const on = chosen.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChosen(on ? chosen.filter((x) => x !== c.id) : [...chosen, c.id])}
                className={on ? 'rounded-full bg-inverse px-3 py-1.5 text-sm text-inverse-foreground' : 'rounded-full bg-card px-3 py-1.5 text-sm inset-shadow-line'}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function InviteCardB({ wsId, me }: { readonly wsId: string; readonly me: string }) {
  const [email, setEmail] = useState('');
  const [all, setAll] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [sent, setSent] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Покани</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-64 flex-1 flex-col gap-1.5">
            <Label htmlFor="b-inv">Имейл</Label>
            <Input id="b-inv" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ime@firma.bg" />
          </div>
        </div>
        <ScopePicker wsId={wsId} all={all} chosen={chosen} onAll={setAll} onChosen={setChosen} />
        <div className="flex items-center gap-3">
          <Button
            disabled={email === '' || (!all && chosen.length === 0)}
            onClick={() => {
              actions.invite(wsId, email, all ? 'all' : chosen, me);
              setSent(email);
              setEmail('');
              setChosen([]);
            }}
          >
            Покани
          </Button>
          {sent !== null && <span className="text-sm text-success">Поканата за {sent} е готова. Копирай линка: https://app.invoicely.bg/invitations/…</span>}
        </div>
      </CardContent>
    </Card>
  );
}

function ScopeDialogB({ wsId, member, onClose }: { readonly wsId: string; readonly member: Member; readonly onClose: () => void }) {
  const world = useWorld();
  const [all, setAll] = useState(member.scope === 'all');
  const [chosen, setChosen] = useState<string[]>(member.scope === 'all' ? [] : [...member.scope]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Достъп на {userById(world, member.userId)?.name}</DialogTitle>
          <DialogDescription>Сега: {scopeText(world, member.scope)}</DialogDescription>
        </DialogHeader>
        <ScopePicker wsId={wsId} all={all} chosen={chosen} onAll={setAll} onChosen={setChosen} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Откажи
          </Button>
          <Button
            disabled={!all && chosen.length === 0}
            onClick={() => {
              actions.setScope(wsId, member.userId, all ? 'all' : chosen);
              onClose();
            }}
          >
            Запиши
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EikStepB({ wsId, onDone }: { readonly wsId: string; readonly onDone: (id: string) => void }) {
  const [eik, setEik] = useState('');
  const [name, setName] = useState('');
  const result = eik.length >= 9 ? lookupEik(eik) : null;
  return (
    <div className="flex flex-col gap-4">
      <FieldB label="ЕИК" className="font-mono" value={eik} onChange={(e) => setEik(e.target.value.replace(/\D/g, ''))} placeholder="9 или 13 цифри" />
      <p className="text-xs text-muted-foreground">{EIK_HINT}</p>
      {result === 'not-found' && <FieldB label="Име на фирмата (не е във VIES)" value={name} onChange={(e) => setName(e.target.value)} />}
      {result !== null && result !== 'invalid' && result !== 'not-found' && (
        <div className="rounded-xl bg-success-soft/50 p-3">
          Във VIES: <b>{result.name}</b>, {result.city}
        </div>
      )}
      <Button
        disabled={result === null || result === 'invalid'}
        onClick={() => {
          if (result === null || result === 'invalid') return;
          onDone(result === 'not-found' ? actions.addCompany(wsId, name === '' ? 'Нова фирма ЕООД' : name, eik, '') : actions.addCompany(wsId, result.name, eik, result.city));
        }}
      >
        Добави фирмата
      </Button>
    </div>
  );
}

function CompanyNewB({ wsId, onBack, onDone }: { readonly wsId: string; readonly onBack: () => void; readonly onDone: (id: string) => void }) {
  const world = useWorld();
  return (
    <div className="mx-auto flex max-w-narrow flex-col gap-6">
      <PageHeader
        back={
          <a href="#" onClick={(e) => { e.preventDefault(); onBack(); }}>
            Фирми
          </a>
        }
        title="Добави фирма"
        description={`В „${workspaceById(world, wsId)?.name ?? ''}“`}
      />
      <Card>
        <CardContent>
          <EikStepB wsId={wsId} onDone={onDone} />
        </CardContent>
      </Card>
    </div>
  );
}

function FirstCompanyB({ wsId, onDone }: { readonly wsId: string; readonly onDone: (id: string) => void }) {
  const world = useWorld();
  const me = membership(world, wsId, world.workspaces.find((w) => w.id === wsId)?.ownUserId ?? '');
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-4 pt-8">
      <Card>
        <CardHeader>
          <h1 className="text-2xl font-extrabold tracking-tight">Добави първата си фирма</h1>
          <p className="text-muted-foreground">Въведи ЕИК. Името и адресът идват от VIES.</p>
        </CardHeader>
        <CardContent>{me !== undefined && <EikStepB wsId={wsId} onDone={onDone} />}</CardContent>
      </Card>
      <p className="text-center text-sm text-muted-foreground">Чакаш покана от счетоводител? Фирмите му ще се появят тук.</p>
    </div>
  );
}
