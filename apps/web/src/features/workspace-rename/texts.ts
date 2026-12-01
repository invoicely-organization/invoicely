// Texts of the rename of the workspace (ADR-001 "14. Текстове и език"); INV-80 К10–К12.
export const workspaceRenameTexts = {
  name: 'Име на кантората',
  save: 'Запиши',
  required: 'Задължително поле',
  max200: 'До 200 знака',
  saved: 'Записано',
  saveFailed: 'Кантората не се записа',
  conflictTitle: 'Кантората е променена',
  conflict: (who: string, time: string) => `Кантората е променена от ${who} в ${time}. Твоите промени не са записани.`,
  conflictNames: (theirs: string, mine: string) => `Сега: „${theirs}“. Твоето: „${mine}“.`,
} as const;
