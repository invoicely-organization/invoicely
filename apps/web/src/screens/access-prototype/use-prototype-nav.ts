// PROTOTYPE, throwaway. Where the prototype is, all in the address (?variant=&persona=&screen=&ws=&company=), so a
// reload or a shared link opens the same place.
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { PersonaId } from './prototype-store';

export type Screen = 'login' | 'register' | 'invite' | 'home' | 'company' | 'people' | 'company-new' | 'workspace';

export interface PrototypeSearch {
  readonly variant?: string;
  readonly persona?: string;
  readonly screen?: string;
  readonly ws?: string;
  readonly company?: string;
  readonly section?: string;
}

export interface Nav {
  readonly variant: string;
  readonly persona: PersonaId;
  readonly screen: Screen;
  readonly ws: string | undefined;
  readonly company: string | undefined;
  readonly section: string;
  readonly go: (patch: PrototypeSearch) => void;
}

const SCREENS: readonly Screen[] = ['login', 'register', 'invite', 'home', 'company', 'people', 'company-new', 'workspace'];
const PERSONA_IDS: readonly PersonaId[] = ['yoan', 'maria', 'petar', 'georgi', 'new'];

export function usePrototypeNav(): Nav {
  const search: PrototypeSearch = useSearch({ strict: false });
  const navigate = useNavigate();
  const persona = PERSONA_IDS.find((p) => p === search.persona) ?? 'yoan';
  const screen = SCREENS.find((s) => s === search.screen) ?? 'login';
  return {
    variant: search.variant ?? 'A',
    persona,
    screen,
    ws: search.ws,
    company: search.company,
    section: search.section ?? 'sales',
    go: (patch) => {
      void navigate({
        to: '/prototype/access',
        search: (prev: PrototypeSearch) => {
          const next: Record<string, string> = {};
          for (const [k, v] of Object.entries({ ...prev, ...patch })) if (typeof v === 'string' && v !== '') next[k] = v;
          return next;
        },
        replace: true,
      });
    },
  };
}
