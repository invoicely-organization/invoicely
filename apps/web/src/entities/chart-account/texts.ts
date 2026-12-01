import type { ChartAccountType } from './chart-account-queries';

// Texts of an account (ADR-001 "14. Текстове и език"; ADR-003 §9: активна, пасивна или двойна).
export const chartAccountTexts = {
  types: {
    active: 'активна',
    passive: 'пасивна',
    bifunctional: 'двойна',
  } satisfies Record<ChartAccountType, string>,
} as const;
