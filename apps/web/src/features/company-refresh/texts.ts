// Texts of „Провери сега“ (ADR-001 "14. Текстове и език"; INV-86 К11, К13, К25).
export const companyRefreshTexts = {
  refresh: 'Провери сега',
  // „Последна проверка: 30.11.2026, 14:05“ (ADR-001 §7: the moment in Bulgarian time).
  lastCheck: (date: string, time: string) => `Последна проверка: ${date}, ${time}`,
  checked: 'Проверката мина',
  // When the api says nothing of its own (ADR-001 §11: the code and the message of the failed job are shown).
  failed: 'Проверката не мина',
  code: (code: string) => `Код: ${code}`,
  retry: 'Опитай пак',
} as const;
