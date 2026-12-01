// Texts of the shared components (ADR-001 "14. Текстове и език").
export const sharedComponentsTexts = {
  loading: 'Зарежда се',
  retry: 'Опитай пак',
  requestId: (id: string): string => `Номер на заявката: ${id}`,
} as const;
