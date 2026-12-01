// Texts of the card of a company (ADR-001 "14. Текстове и език"); INV-82 К6, К9, К10; INV-83 К7, К8.
export const companyEditTexts = {
  name: 'Име',
  vatNumber: 'ДДС номер',
  vatRegisteredFrom: 'ДДС регистрация от',
  street: 'Улица',
  streetNo: 'Номер',
  city: 'Град',
  postalCode: 'Пощенски код',
  region: 'Област',
  country: 'Държава',
  phone: 'Телефон',
  email: 'Имейл',
  startDate: 'Дата на старт',
  // INV-86 К6: the deadlines of обр. 1 и обр. 6 and the reminder of Приложение 9 come from it.
  hasEmployees: 'Има служители',
  yesNo: (on: boolean) => (on ? 'да' : 'не'),
  startDateBeforeRegistered: (date: string) => `Датата на старт не може да е преди „Регистрирана на“ (${date})`,
  save: 'Запиши',
  // INV-217 К2: the toast after a save.
  saved: 'Промените са записани.',
  saveFailed: 'Фирмата не се записа',
  conflictTitle: 'Фирмата е променена',
  conflict: (who: string, time: string) => `Фирмата е променена от ${who} в ${time}. Твоите промени не са записани.`,
  conflictField: (label: string, theirs: string, mine: string) => `${label}: сега „${theirs}“, твоето „${mine}“.`,
} as const;
