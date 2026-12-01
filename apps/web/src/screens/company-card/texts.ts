// Texts of the card of a company (ADR-001 "14. Текстове и език"); INV-82 К6, К12.
export const companyCardTexts = {
  eik: (eik: string) => `ЕИК ${eik}`,
  keptSince: (date: string) => `Води се от ${date}`,
  registeredOn: (date: string) => `Регистрирана на ${date}`,
  noAccess: 'Нямаш достъп до тази фирма',
  loadError: 'Фирмата не се зареди',
} as const;
