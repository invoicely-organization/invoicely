// Texts of a company shared by its screens (ADR-001 "14. Текстове и език"): the sections of the card (INV-83) and the
// answer of a company the user has no access to (ADR-001 §11).
export const companyTexts = {
  sectionsLabel: 'Раздели на фирмата',
  sections: {
    data: 'Данни на фирмата',
    periods: 'Периоди',
    chart: 'Сметкоплан',
    // INV-86 К19: „Задачи“ and „Срокове“ at their own addresses.
    tasks: 'Задачи',
    deadlines: 'Срокове',
  },
  // The muted line under the title of a section: „Фирма А ЕООД · месеците от датата на старт …“.
  subtitle: (company: string, description: string) => `${company} · ${description}`,
  noAccess: 'Нямаш достъп до тази фирма',
  // ADR-001 §11 „с линк към таблото“; INV-217 К3.
  toDashboard: 'Към таблото',
  // INV-217: the link back at the start of every screen of a company (PageHeader); its screens are reached from the
  // dashboard and from „Още“, so back is the dashboard.
  back: 'Табло',
} as const;
