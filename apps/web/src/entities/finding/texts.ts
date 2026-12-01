import type { FindingSeverity } from '@invoicely/shared';

// Texts of a finding (ADR-001 "14. Текстове и език"). The severity is shown in words next to the text, never only as a
// colour (ADR-001 §16); the words are those of ADR-010 "Тежест".
export const findingTexts = {
  severity: {
    blocking: 'Блокираща',
    critical: 'Критична',
    warning: 'Предупреждение',
    info: 'Информация',
  } satisfies Readonly<Record<FindingSeverity, string>>,
} as const;
