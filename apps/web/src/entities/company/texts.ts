// Texts of a company shared by its screens (ADR-001 "14. Текстове и език"): the sections of the card (INV-83), the
// answer of a company the user has no access to (ADR-001 §11) and the states of the list of the firms of the workspace,
// on the dashboard (INV-82 К14) and in the switcher of the top bar (INV-90 К10), and the words of the state of a
// company (INV-88).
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
  list: {
    empty: 'Още нямаш фирми',
    noMatch: 'Няма фирми по търсенето',
    loadError: 'Фирмите не се заредиха',
  },
  // INV-88 К2–К5: the state of a company, always with its word (ADR-001 §8).
  states: { red: 'спешно', yellow: 'има работа', green: 'наред' },
} as const;
