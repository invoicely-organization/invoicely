/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. Variant C „Фирмата в центъра“: the workspace almost disappears. „/“ is a grid of tiles, one per
// company the user can open, from every workspace (a filter by workspace above it). Access is given from the company,
// like sharing a file: „Сподели“ on the company asks for an email and „само тази фирма / всички фирми на <пространство>“.
// The login is one field first: the email decides whether a password or a registration follows.
import { useState } from 'react';
import { ArrowRight, Plus, Search, Share2, UserMinus } from 'lucide-react';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, CardContent } from '../../components/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/modal';
import { FirmDot } from '../../components/firm-dot';
import { Input } from '../../components/input';
import { Label } from '../../components/label';
import { Logo } from '../../components/logo';
import { cn } from '../../components/utils';
import {
  EIK_HINT,
  actions,
  allVisibleCompanies,
  canManage,
  companiesOf,
  invitationsOf,
  lookupEik,
  membersOf,
  peopleWithAccess,
  scopeText,
  userById,
  workspaceById,
  workspacesOf,
  useWorld,
} from './prototype-store';
import { usePrototypeNav, type Nav } from './use-prototype-nav';
import { pendingInvitationFor } from './invitation-for';

export function VariantC() {
  const nav = usePrototypeNav();
  if (nav.screen === 'login' || nav.screen === 'register' || nav.screen === 'invite') return <EmailFirstC nav={nav} />;
  return <ShellC nav={nav} />;
}

// --- Before the login: one field first ----------------------------------------------------------------------------

function EmailFirstC({ nav }: { readonly nav: Nav }) {
  const world = useWorld();
  const me = userById(world, nav.persona);
  const invitation = nav.screen === 'invite' ? pendingInvitationFor(world, nav.persona) : undefined;
  const [email, setEmail] = useState(invitation?.email ?? me?.email ?? '');
  const [step, setStep] = useState<'email' | 'password' | 'new'>(invitation !== undefined ? 'new' : 'email');
  const known = nav.screen === 'login';

  function finish(): void {
    if (invitation !== undefined) actions.acceptInvitation(invitation.id, nav.persona);
    else if (step === 'new') actions.register(nav.persona);
    nav.go({ screen: 'home', ws: '', company: '' });
  }

  return (
    <div className="flex min-h-screen flex-col items-center bg-canvas px-4 pt-[12vh] pb-24">
      <Logo>Invoicely</Logo>
      <div className="mt-10 flex w-full max-w-md flex-col gap-5">
        {invitation !== undefined ? (
          <div className="flex flex-col gap-2 text-center">
            <h1 className="font-display text-4xl font-bold leading-tight">
              {userById(world, invitation.byUserId)?.name} сподели с теб {invitation.scope === 'all' ? 'фирмите си' : scopeText(world, invitation.scope)}
            </h1>
            <p className="text-muted-foreground">в „{workspaceById(world, invitation.workspaceId)?.name}“</p>
          </div>
        ) : (
          <h1 className="text-center font-display text-4xl font-bold leading-tight">
            {step === 'email' ? 'Здравей' : step === 'password' ? 'Добре дошъл отново' : 'Нов профил'}
          </h1>
        )}
        <div className="flex items-center gap-2 rounded-full bg-card p-1.5 pl-5 inset-shadow-line">
          <input
            aria-label="Имейл"
            className="h-10 flex-1 bg-transparent text-lg outline-none"
            value={email}
            readOnly={step !== 'email'}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Имейл"
          />
          {step === 'email' && (
            <Button size="icon" aria-label="Напред" onClick={() => setStep(known ? 'password' : 'new')}>
              <ArrowRight />
            </Button>
          )}
          {step !== 'email' && invitation === undefined && (
            <Button variant="ghost" size="sm" onClick={() => setStep('email')}>
              Смени
            </Button>
          )}
        </div>
        {step === 'new' && (
          <div className="flex items-center rounded-full bg-card p-1.5 pl-5 inset-shadow-line">
            <input aria-label="Име и фамилия" className="h-10 flex-1 bg-transparent text-lg outline-none" defaultValue={me?.name ?? ''} placeholder="Име и фамилия" />
          </div>
        )}
        {step !== 'email' && (
          <div className="flex items-center gap-2 rounded-full bg-card p-1.5 pl-5 inset-shadow-line">
            <input aria-label="Парола" type="password" className="h-10 flex-1 bg-transparent text-lg outline-none" defaultValue="password" />
            <Button onClick={finish}>{step === 'password' ? 'Влез' : invitation !== undefined ? 'Приеми' : 'Създай'}</Button>
          </div>
        )}
        <p className="text-center text-sm text-muted-foreground">
          {step === 'email' ? 'Ако имейлът е нов, създаваме профил. Ако не, искаме паролата.' : 'Забравена парола?'}
        </p>
      </div>
    </div>
  );
}

// --- After the login ---------------------------------------------------------------------------------------------

function ShellC({ nav }: { readonly nav: Nav }) {
  const world = useWorld();
  const me = userById(world, nav.persona);
  const [q, setQ] = useState('');
  return (
    <div className="min-h-screen bg-canvas">
      <header className="mx-auto flex max-w-content items-center gap-4 px-4 pt-4 pb-1">
        <button type="button" onClick={() => nav.go({ screen: 'home', company: '', ws: '' })}>
          <Logo>Invoicely</Logo>
        </button>
        <div className="mx-auto flex h-11 w-full max-w-xl items-center gap-2 rounded-full bg-card px-4">
          <Search className="size-4 text-muted-foreground" />
          <input
            className="h-full flex-1 bg-transparent outline-none"
            placeholder="Търси фирма по име или ЕИК"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (nav.screen !== 'home') nav.go({ screen: 'home', company: '' });
            }}
          />
        </div>
        <button
          type="button"
          title={`${me?.name ?? ''} · Изход`}
          onClick={() => nav.go({ screen: 'login', ws: '', company: '' })}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft font-display font-bold text-primary-text"
        >
          {me?.name.charAt(0)}
        </button>
      </header>
      <main className="mx-auto max-w-content px-4 pt-7 pb-24">
        {nav.screen === 'company' && nav.company !== undefined ? (
          <CompanyC companyId={nav.company} me={nav.persona} onWorkspace={(ws) => nav.go({ screen: 'workspace', ws, company: '' })} />
        ) : nav.screen === 'workspace' && nav.ws !== undefined ? (
          <WorkspaceC wsId={nav.ws} me={nav.persona} onOpen={(id) => nav.go({ screen: 'company', company: id })} />
        ) : (
          <GridC nav={nav} q={q} />
        )}
      </main>
    </div>
  );
}

function GridC({ nav, q }: { readonly nav: Nav; readonly q: string }) {
  const world = useWorld();
  const [filter, setFilter] = useState<string>('');
  const [adding, setAdding] = useState(false);
  const workspaces = workspacesOf(world, nav.persona).filter((ws) => allVisibleCompanies(world, nav.persona).some((c) => c.workspaceId === ws.id) || ws.ownUserId === nav.persona);
  const companies = allVisibleCompanies(world, nav.persona)
    .filter((c) => filter === '' || c.workspaceId === filter)
    .filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) || c.eik.includes(q));
  const managed = workspaces.filter((ws) => canManage(world, ws.id, nav.persona));

  if (allVisibleCompanies(world, nav.persona).length === 0) {
    const own = managed[0];
    return own === undefined ? null : <FirstC wsId={own.id} onDone={(id) => nav.go({ screen: 'company', company: id })} />;
  }

  return (
    <div className="flex flex-col gap-6">
      {workspaces.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {[{ id: '', name: 'Всички' }, ...workspaces].map((ws) => (
            <button
              key={ws.id}
              type="button"
              onClick={() => setFilter(ws.id)}
              className={cn('h-9 rounded-full px-4 text-sm font-semibold', filter === ws.id ? 'bg-inverse text-inverse-foreground' : 'bg-card hover:inset-shadow-line')}
            >
              {ws.name}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-stack">
        {companies.map((c) => {
          const ws = workspaceById(world, c.workspaceId);
          const people = peopleWithAccess(world, c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => nav.go({ screen: 'company', company: c.id })}
              className="flex min-h-40 flex-col gap-3 rounded-3xl bg-card p-card text-left hover:inset-shadow-line-strong"
            >
              <FirmDot name={c.name} className="size-6 rounded-md" />
              <span className="font-display text-xl leading-tight font-bold">{c.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{c.eik}</span>
              <span className="mt-auto flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">{ws?.name}</span>
                <span className="flex -space-x-1.5">
                  {people.slice(0, 4).map((p) => (
                    <span key={p.user.id} className="flex size-6 items-center justify-center rounded-full bg-primary-soft text-2xs font-bold text-primary-text ring-2 ring-card">
                      {p.user.name.charAt(0)}
                    </span>
                  ))}
                </span>
              </span>
            </button>
          );
        })}
        {managed.length > 0 && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-border text-muted-foreground hover:border-foreground hover:text-foreground"
          >
            <Plus className="size-6" />
            <span className="font-semibold">Добави фирма</span>
          </button>
        )}
      </div>
      {adding && <AddCompanyDialogC wsOptions={managed.map((w) => w.id)} onClose={() => setAdding(false)} onDone={(id) => nav.go({ screen: 'company', company: id })} />}
    </div>
  );
}

function EikC({ wsId, onDone }: { readonly wsId: string; readonly onDone: (id: string) => void }) {
  const [eik, setEik] = useState('');
  const result = eik.length >= 9 ? lookupEik(eik) : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-full bg-card p-1.5 pl-5 inset-shadow-line">
        <input
          aria-label="ЕИК"
          className="h-10 flex-1 bg-transparent font-mono text-lg outline-none"
          placeholder="ЕИК"
          value={eik}
          onChange={(e) => setEik(e.target.value.replace(/\D/g, ''))}
        />
        <Button
          disabled={result === null || result === 'invalid'}
          onClick={() => {
            if (result === null || result === 'invalid') return;
            onDone(result === 'not-found' ? actions.addCompany(wsId, `Фирма ${eik}`, eik, '') : actions.addCompany(wsId, result.name, eik, result.city));
          }}
        >
          Добави
        </Button>
      </div>
      <p className="text-center text-sm text-muted-foreground">
        {result === null || result === 'invalid'
          ? EIK_HINT
          : result === 'not-found'
            ? 'Не е във VIES: ще добавиш името и адреса после.'
            : `${result.name}, ${result.city}`}
      </p>
    </div>
  );
}

function FirstC({ wsId, onDone }: { readonly wsId: string; readonly onDone: (id: string) => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 pt-[8vh] text-center">
      <h1 className="font-display text-4xl font-bold leading-tight">Коя е първата ти фирма?</h1>
      <EikC wsId={wsId} onDone={onDone} />
    </div>
  );
}

function AddCompanyDialogC({ wsOptions, onClose, onDone }: { readonly wsOptions: readonly string[]; readonly onClose: () => void; readonly onDone: (id: string) => void }) {
  const world = useWorld();
  const [wsId, setWsId] = useState(wsOptions[0] ?? '');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Добави фирма</DialogTitle>
          <DialogDescription>Данните идват от VIES по ЕИК.</DialogDescription>
        </DialogHeader>
        {wsOptions.length > 1 && (
          <div className="flex flex-col gap-1.5">
            <Label>Къде</Label>
            <div className="flex flex-wrap gap-2">
              {wsOptions.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setWsId(id)}
                  className={cn('h-9 rounded-full px-4 text-sm font-semibold', wsId === id ? 'bg-inverse text-inverse-foreground' : 'bg-secondary')}
                >
                  {workspaceById(world, id)?.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <EikC wsId={wsId} onDone={onDone} />
      </DialogContent>
    </Dialog>
  );
}

function CompanyC({ companyId, me, onWorkspace }: { readonly companyId: string; readonly me: string; readonly onWorkspace: (ws: string) => void }) {
  const world = useWorld();
  const [sharing, setSharing] = useState(false);
  const c = world.companies.find((x) => x.id === companyId);
  if (c === undefined) return null;
  const ws = workspaceById(world, c.workspaceId);
  const manage = canManage(world, c.workspaceId, me);
  const people = peopleWithAccess(world, c.id);
  const pending = invitationsOf(world, c.workspaceId).filter((i) => i.scope === 'all' || i.scope.includes(c.id));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <button type="button" className="w-fit text-sm text-muted-foreground hover:text-foreground" onClick={() => onWorkspace(c.workspaceId)}>
              {ws?.name} ›
            </button>
            <h1 className="text-display font-bold tracking-tight">{c.name}</h1>
            <p className="text-muted-foreground">
              ЕИК <span className="font-mono">{c.eik}</span> · {c.city}
            </p>
          </div>
          {manage && (
            <Button onClick={() => setSharing(true)}>
              <Share2 /> Сподели
            </Button>
          )}
        </div>
        <Card variant="dashed">
          <CardContent className="py-16 text-center text-muted-foreground">Тук е фирмата: фактури, разходи, отчети (следващите сектори).</CardContent>
        </Card>
      </div>
      <Card className="h-fit">
        <CardContent className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-bold">Хора с достъп</h2>
          {people.map(({ user, member }) => (
            <div key={user.id} className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary-text">{user.name.charAt(0)}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold">
                  {user.name} {user.id === me && <span className="font-normal text-muted-foreground">(ти)</span>}
                </span>
                <span className="text-xs text-muted-foreground">{member.scope === 'all' ? `всички фирми на ${ws?.name ?? ''}` : 'само тази фирма'}</span>
              </span>
              {manage && member.scope !== 'all' && (
                <button
                  type="button"
                  aria-label="Махни достъпа"
                  className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  onClick={() => {
                    const rest = member.scope === 'all' ? [] : member.scope.filter((id) => id !== c.id);
                    if (rest.length === 0) actions.removeMember(c.workspaceId, user.id);
                    else actions.setScope(c.workspaceId, user.id, rest);
                  }}
                >
                  <UserMinus className="size-4" />
                </button>
              )}
            </div>
          ))}
          {pending.map((i) => (
            <div key={i.id} className="flex items-center gap-3 opacity-70">
              <span className="flex size-8 items-center justify-center rounded-full bg-chip text-sm">?</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold">{i.email}</span>
                <span className="text-xs text-muted-foreground">покана до {i.validUntil}</span>
              </span>
              {manage && (
                <Button variant="ghost" size="sm" onClick={() => actions.cancelInvitation(i.id)}>
                  Отмени
                </Button>
              )}
            </div>
          ))}
          {!manage && <p className="text-xs text-muted-foreground">Споделят само хората с достъп до всички фирми.</p>}
        </CardContent>
      </Card>
      {sharing && ws !== undefined && <ShareDialogC companyId={c.id} wsId={ws.id} me={me} onClose={() => setSharing(false)} />}
    </div>
  );
}

function ShareDialogC({ companyId, wsId, me, onClose }: { readonly companyId: string; readonly wsId: string; readonly me: string; readonly onClose: () => void }) {
  const world = useWorld();
  const c = world.companies.find((x) => x.id === companyId);
  const ws = workspaceById(world, wsId);
  const [email, setEmail] = useState('');
  const [reach, setReach] = useState<'one' | 'all'>('one');
  const [done, setDone] = useState<string | null>(null);

  function share(): void {
    // An existing member with chosen companies gets this one added; anyone else gets an invitation.
    const user = world.users.find((u) => u.email === email);
    const member = user === undefined ? undefined : membersOf(world, wsId).find((m) => m.userId === user.id);
    if (member !== undefined && user !== undefined) {
      actions.setScope(wsId, user.id, reach === 'all' || member.scope === 'all' ? 'all' : [...member.scope, companyId]);
      setDone(`${user.name} вече вижда ${reach === 'all' ? 'всички фирми' : (c?.name ?? '')}.`);
    } else {
      actions.invite(wsId, email, reach === 'all' ? 'all' : [companyId], me);
      setDone(`Поканата до ${email} е изпратена.`);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Сподели „{c?.name}“</DialogTitle>
          <DialogDescription>Човекът получава имейл с линк.</DialogDescription>
        </DialogHeader>
        {done !== null ? (
          <div className="flex flex-col gap-3">
            <p>{done}</p>
            <Button className="self-end" onClick={onClose}>
              Готово
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c-share">Имейл</Label>
              <Input id="c-share" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ime@firma.bg" />
            </div>
            <div className="flex flex-col gap-2">
              {(
                [
                  ['one', `Само ${c?.name ?? ''}`, 'Работи само в тази фирма.'],
                  ['all', `Всички фирми на „${ws?.name ?? ''}“`, `Сега ${companiesOf(world, wsId).length}, и бъдещите. Може да споделя и да добавя фирми.`],
                ] as const
              ).map(([value, title, text]) => (
                <label key={value} className={cn('flex cursor-pointer gap-3 rounded-xl p-3', reach === value ? 'bg-secondary inset-shadow-line-pressed' : 'inset-shadow-line')}>
                  <input type="radio" className="mt-1 accent-primary" checked={reach === value} onChange={() => setReach(value)} />
                  <span className="flex flex-col">
                    <span className="font-semibold">{title}</span>
                    <span className="text-sm text-muted-foreground">{text}</span>
                  </span>
                </label>
              ))}
            </div>
            <Button disabled={email === ''} onClick={share}>
              Сподели
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function WorkspaceC({ wsId, me, onOpen }: { readonly wsId: string; readonly me: string; readonly onOpen: (id: string) => void }) {
  const world = useWorld();
  const ws = workspaceById(world, wsId);
  const manage = canManage(world, wsId, me);
  const [name, setName] = useState(ws?.name ?? '');
  return (
    <div className="mx-auto flex max-w-narrow flex-col gap-6">
      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">Пространство</span>
        {manage ? (
          <div className="flex items-center gap-2">
            <Input className="h-14 font-display text-3xl font-bold" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => actions.renameWorkspace(wsId, name)} />
          </div>
        ) : (
          <h1 className="text-display font-bold">{ws?.name}</h1>
        )}
      </div>
      <Card>
        <CardContent className="flex flex-col divide-y">
          {membersOf(world, wsId).map((m) => {
            const u = userById(world, m.userId);
            return (
              <div key={m.userId} className="flex flex-wrap items-center gap-3 py-3">
                <span className="flex-1 font-semibold">{u?.name}</span>
                <Badge variant={m.scope === 'all' ? 'default' : 'outline'}>{scopeText(world, m.scope)}</Badge>
              </div>
            );
          })}
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        {companiesOf(world, wsId).map((c) => (
          <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm font-semibold hover:inset-shadow-line">
            <FirmDot name={c.name} /> {c.name}
          </button>
        ))}
      </div>
    </div>
  );
}
