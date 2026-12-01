// Texts of the screen "Кантора" (ADR-001 "14. Текстове и език"); INV-80, INV-85.
export const workspaceScreenTexts = {
  title: 'Кантора',
  loadError: 'Кантората не се зареди',
  sections: 'Раздели на кантората',
  details: 'Данни',
  team: 'Екип',
  members: 'Членове',
  creator: 'създал кантората',
  pending: 'Чакащи покани',
  noPending: 'Няма чакащи покани',
  validUntil: (date: string) => `Важи до ${date}`,
  teamLoadError: 'Екипът не се зареди',
} as const;
