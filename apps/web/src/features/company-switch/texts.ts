// Texts of the switcher of the firm in the top bar (ADR-001 "14. Текстове и език"); INV-90.
export const companySwitchTexts = {
  // К1, К15: the pill on the dashboard and outside a firm; К4, К12: the first row of the menu.
  allFirms: 'Всички фирми',
  allFirmsHint: 'Таблото и сроковете',
  // The name of the panel for a screen reader (the prototype's `.firm-pop`).
  menu: 'Избери фирма',
  search: 'Търси фирма или ЕИК',
  clearSearch: 'Изчисти търсенето',
  // К16: the labels over the groups.
  recent: 'Последно отворени',
  firms: 'Фирми',
  // К13: under the name of a firm; INV-88 К27: with its state, in the words of the dashboard.
  eikAndState: (eik: string, state: string) => `ЕИК ${eik} · ${state}`,
} as const;
