// Texts of the removal of a member (ADR-001 "14. Текстове и език"); INV-85 К12.
export const memberRemoveTexts = {
  remove: 'Премахни',
  question: (name: string) => `Да премахна ли ${name} от кантората? Той губи достъпа до всички фирми.`,
  notRemoved: 'Членът не е премахнат. Опитай пак.',
} as const;
