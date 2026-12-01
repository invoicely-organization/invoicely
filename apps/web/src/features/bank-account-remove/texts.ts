// Texts of removing a bank account (ADR-001 "14. Текстове и език"; INV-92 К10, К20, К21).
export const bankAccountRemoveTexts = {
  remove: 'Махни',
  cancel: 'Отказ',
  // К10: the question is the title of the confirmation, what follows from it is the line under it.
  question: (shortIban: string): string => `Да махна ли сметката ${shortIban}?`,
  consequence: 'Подсметката ѝ в сметкоплана също се маха.',
  removed: (shortIban: string): string => `Сметката ${shortIban} е махната.`,
  notRemoved: 'Сметката не се махна. Опитай пак.',
} as const;
