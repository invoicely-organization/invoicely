// Texts of making an account the default (ADR-001 "14. Текстове и език"; INV-92 К20, К21).
export const bankAccountDefaultTexts = {
  makeDefault: 'Направи по подразбиране',
  done: (shortIban: string): string => `${shortIban} е сметката по подразбиране.`,
  notDone: 'Сметката не стана по подразбиране. Опитай пак.',
} as const;
