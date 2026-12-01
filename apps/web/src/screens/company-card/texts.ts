// Texts of the card of a company (ADR-001 "14. Текстове и език"); INV-82 К6, К12.
export const companyCardTexts = {
  eik: (eik: string) => `ЕИК ${eik}`,
  keptSince: (date: string) => `Води се от ${date}`,
  // INV-83: after "Води се от" on the same line, when the company has "Регистрирана на".
  registeredOn: (date: string) => ` · Регистрирана на ${date}`,
  noAccess: 'Нямаш достъп до тази фирма',
  loadError: 'Фирмата не се зареди',
  // INV-92 К1, К18: the section „Банкови сметки“ of the card.
  bankAccounts: 'Банкови сметки',
  noBankAccounts: 'Още няма банкови сметки',
  bankAccountsLoadError: 'Банковите сметки не се заредиха',
} as const;
