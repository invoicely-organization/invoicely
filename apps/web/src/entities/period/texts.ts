import type { PeriodKind } from './period-queries';

// Texts of a period (ADR-001 "14. Текстове и език"; INV-83 К2: „Счетоводство“ and „ДДС“, „отворен“).
export const periodTexts = {
  kinds: {
    accounting: 'Счетоводство',
    vat: 'ДДС',
  } satisfies Record<PeriodKind, string>,
  open: 'отворен',
  locked: 'заключен',
} as const;
