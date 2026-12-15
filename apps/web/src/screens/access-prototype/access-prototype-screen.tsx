/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway (branch prototype/vhod-firmi-i-dostap, never merged).
// Question: what should the sector „Вход, фирми и достъп“ look like? Three structurally different variants of the whole
// sector (login, registration, invitation, first company, companies, people and access), switchable with ?variant=
// on /prototype/access. Outside the login of the app and without the api: the data is in memory (prototype-store.ts).
// The bar also switches the persona (who is logged in) and the starting screen, and shows the access records.
import { useState } from 'react';
import { PrototypeSwitcher } from '../../components/prototype-switcher';
import { PERSONAS, accessRecords, actions, useWorld, type PersonaId } from './prototype-store';
import { usePrototypeNav } from './use-prototype-nav';
import { VariantA } from './variant-a';
import { VariantB } from './variant-b';
import { VariantC } from './variant-c';

const VARIANTS = [
  { key: 'A', name: 'Пространство отляво, разделите в лентата' },
  { key: 'A2', name: 'Пространство отляво, разделите отгоре' },
  { key: 'B', name: 'Групи на началната' },
  { key: 'C', name: 'Фирмата в центъра' },
] as const;

const SCREENS = [
  { value: 'login', label: 'Вход' },
  { value: 'register', label: 'Регистрация' },
  { value: 'invite', label: 'Линк на покана' },
  { value: 'home', label: 'След входа' },
] as const;

export function AccessPrototypeScreen() {
  const nav = usePrototypeNav();
  const world = useWorld();
  const [showState, setShowState] = useState(false);
  const select = 'h-7 rounded-md bg-white/10 px-2 text-xs text-white [&>option]:text-black';

  return (
    <>
      {nav.variant === 'B' ? <VariantB /> : nav.variant === 'C' ? <VariantC /> : <VariantA sectionsAt={nav.variant === 'A2' ? 'top' : 'side'} />}
      {showState && (
        <div className="fixed right-4 bottom-20 z-[100] max-h-[60vh] w-[26rem] overflow-y-auto rounded-2xl bg-black/90 p-4 text-xs text-white shadow-lg">
          <p className="mb-2 font-semibold">Записи за достъп (потребител × фирма), {accessRecords(world).length}</p>
          <table className="w-full">
            <tbody>
              {accessRecords(world).map((r) => (
                <tr key={`${r.user}-${r.company}`} className="border-t border-white/10">
                  <td className="py-1 pr-2">{r.user}</td>
                  <td className="py-1 pr-2">{r.company}</td>
                  <td className="py-1 text-white/60">{r.workspace}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 mb-1 font-semibold">Чакащи покани</p>
          {world.invitations.length === 0 && <p className="text-white/60">няма</p>}
          {world.invitations.map((i) => (
            <p key={i.id}>
              {i.email} → {i.scope === 'all' ? 'всички фирми' : `${String(i.scope.length)} фирми`}
            </p>
          ))}
        </div>
      )}
      <PrototypeSwitcher variants={VARIANTS} current={nav.variant} onChange={(variant) => nav.go({ variant })}>
        <select
          aria-label="Кой е влязъл"
          className={select}
          value={nav.persona}
          onChange={(e) => {
            const p = PERSONAS.find((x) => x.id === e.target.value);
            if (p !== undefined) nav.go({ persona: p.id satisfies PersonaId, screen: p.start, ws: '', company: '' });
          }}
        >
          {PERSONAS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <select aria-label="Екран" className={select} value={SCREENS.some((s) => s.value === nav.screen) ? nav.screen : 'home'} onChange={(e) => nav.go({ screen: e.target.value, ws: '', company: '' })}>
          {SCREENS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <button type="button" className="rounded-md px-2 py-1 hover:bg-white/15" onClick={() => setShowState(!showState)}>
          Състояние
        </button>
        <button
          type="button"
          className="rounded-md px-2 py-1 hover:bg-white/15"
          onClick={() => {
            actions.reset();
            nav.go({ ws: '', company: '' });
          }}
        >
          Начални данни
        </button>
      </PrototypeSwitcher>
    </>
  );
}
