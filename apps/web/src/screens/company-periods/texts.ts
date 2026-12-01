// Texts of the section „Периоди“ of a company (ADR-001 "14. Текстове и език"; INV-83 К2, К3).
export const companyPeriodsTexts = {
  title: 'Периоди',
  description: 'Месеците на фирмата от датата на старт, отделно за счетоводството и за ДДС.',
  loadError: 'Периодите не се заредиха',
  empty: 'Фирмата още няма месеци.',
  fiscalYears: 'Финансова година',
  fiscalYear: (year: number, from: string, to: string): string => `${String(year)}: от ${from} до ${to}`,
  months: 'Месеци',
  month: 'Месец',
  kind: 'Вид',
  state: 'Състояние',
} as const;
