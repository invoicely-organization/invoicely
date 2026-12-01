// Texts of the screen "Екип" (ADR-001 "14. Текстове и език"); INV-85.
export const teamScreenTexts = {
  title: 'Екип',
  explanation: 'Всеки в екипа работи с всички фирми на кантората и може да кани колеги.',
  toWorkspace: 'Кантора',
  invite: 'Покани колега',
  members: 'Членове',
  creator: 'създал кантората',
  pending: 'Чакащи покани',
  noPending: 'Няма чакащи покани',
  validUntil: (date: string) => `Важи до ${date}`,
  loadError: 'Екипът не се зареди',
} as const;
