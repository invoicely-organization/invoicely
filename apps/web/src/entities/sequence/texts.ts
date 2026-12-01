import type { SequenceKind } from './sequence-queries';

// Texts of a number sequence (ADR-001 "14. Текстове и език"; INV-161, the tables of "Какво правим").
export const sequenceTexts = {
  labels: {
    invoice: 'Фактури и известия',
    protocol_117: 'Протоколи по чл. 117',
    sales_report: 'Отчети за продажби',
  } satisfies Record<SequenceKind, string>,
  notSet: 'Началният номер не е зададен',
  nextNumber: (n: string): string => `Следващ номер: ${n}`,
  lastNumber: (n: string): string => `Последен издаден: ${n}`,
  setOn: (date: string): string => `Зададен на ${date}`,
} as const;
