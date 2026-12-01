// Texts of the card of a company (ADR-001 "14. Текстове и език"); INV-82 К6, К12; INV-84 (the findings). The title
// „Данни на фирмата“, „Табло“ and „Нямаш достъп до тази фирма“ are the ones of every screen of a company
// (entities/company `companyTexts`).
export const companyCardTexts = {
  // INV-217 К1: the parts of the line under the title, „Фирма А ЕООД · ЕИК 175074752 · Води се от 01.12.2026“.
  separator: ' · ',
  eik: (eik: string) => `ЕИК ${eik}`,
  keptSince: (date: string) => `Води се от ${date}`,
  // INV-83: after "Води се от" on the same line, when the company has "Регистрирана на".
  registeredOn: (date: string) => `Регистрирана на ${date}`,
  // INV-217 К3.
  loadError: 'Фирмата не се зареди',
  findingsLoadError: 'Предупрежденията не се заредиха',
  // INV-92 К1, К18: the section „Банкови сметки“ of the card.
  bankAccounts: 'Банкови сметки',
  noBankAccounts: 'Още няма банкови сметки',
  bankAccountsLoadError: 'Банковите сметки не се заредиха',
} as const;
