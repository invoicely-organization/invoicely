// Texts of a company shared by its screens (ADR-001 "14. Текстове и език"): the sections of the card (INV-83) and the
// answer of a company the user has no access to (ADR-001 §11).
export const companyTexts = {
  sectionsLabel: 'Раздели на фирмата',
  sections: {
    data: 'Данни на фирмата',
    periods: 'Периоди',
    chart: 'Сметкоплан',
  },
  noAccess: 'Нямаш достъп до тази фирма',
  toDashboard: 'Към всички фирми',
} as const;
