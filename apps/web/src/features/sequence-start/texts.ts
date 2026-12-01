// Texts of setting the start number of a sequence (ADR-001 "14. Текстове и език"; INV-161).
export const sequenceStartTexts = {
  field: 'Начален номер',
  set: 'Задай',
  confirmTitle: 'Началният номер се задава веднъж и после не се сменя.',
  confirmDescription: (number: string): string => `Първият документ ще е ${number}.`,
  notSet: 'Номерът не е зададен. Опитай пак.',
  notice: 'Преди първия документ задай началния номер',
  noticeLink: 'Към номерацията',
} as const;
