// PROTOTYPE, throwaway. Where the prototype is, all in the address (?variant=&persona=&screen=&ws=&company=), so a
// reload or a shared link opens the same place.
import { useNavigate, useRouterState, useSearch } from '@tanstack/react-router';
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

// Keys of a screen inside a section (the invoice prototype's open document and filter): a move to another section,
// company or screen drops them.
const INNER_KEYS = ['doc', 'filter'];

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
  // The prototype that uses the frame: /prototype/access or /prototype/faktura.
  const path = useRouterState({ select: (s) => s.location.pathname });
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
        to: path,
        search: (prev: PrototypeSearch) => {
          const next: Record<string, string> = {};
          const moved = patch.section !== undefined || patch.company !== undefined || patch.screen !== undefined;
          for (const [k, v] of Object.entries({ ...prev, ...patch })) if (typeof v === 'string' && v !== '' && !(moved && INNER_KEYS.includes(k))) next[k] = v;
          return next;
        },
        replace: true,
      });
    },
  };
}
