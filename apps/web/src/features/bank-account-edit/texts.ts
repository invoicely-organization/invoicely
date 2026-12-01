// Texts of adding and changing a bank account (ADR-001 "14. Текстове и език"; INV-92 К14, К18–К21). The messages of the
// fields („Невалиден IBAN“, „Задължително поле“) are those of the contract (packages/shared), the same as the api's.
export const bankAccountEditTexts = {
  add: 'Добави сметка',
  edit: 'Промени',
  newTitle: 'Нова банкова сметка',
  editTitle: 'Банкова сметка',
  iban: 'IBAN',
  bank: 'Банка',
  currency: 'Валута',
  save: 'Запиши',
  cancel: 'Отказ',
  added: (shortIban: string): string => `Сметката ${shortIban} е добавена.`,
  saved: 'Промените са записани.',
  notSaved: 'Сметката не се записа. Опитай пак.',
  conflictTitle: 'Сметката е променена',
  conflict: (who: string, time: string): string => `Сметката е променена от ${who} в ${time}. Твоите промени не са записани.`,
  conflictField: (label: string, theirs: string, mine: string): string => `${label}: сега „${theirs}“, твоето „${mine}“.`,
} as const;
