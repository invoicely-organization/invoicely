// Texts of a bank account (ADR-001 "14. Текстове и език"; INV-92 К4, К20).
export const bankAccountTexts = {
  isDefault: 'по подразбиране',
  // The muted line under the IBAN: „Банка ДСК · EUR“.
  subtitle: (bankName: string, currency: string): string => `${bankName} · ${currency}`,
} as const;
