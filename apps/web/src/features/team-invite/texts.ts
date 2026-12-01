// Texts of "Покани" (ADR-001 "14. Текстове и език"); INV-85 К1, К2.
export const teamInviteTexts = {
  invite: 'Покани',
  email: 'Имейл',
  required: 'Задължително поле',
  invalidEmail: 'Невалиден имейл',
  link: 'Линк на поканата',
  copyLink: 'Копирай линка',
  copied: 'Линкът е копиран',
  validUntil: (date: string) => `Важи до ${date}`,
  sendYourself: 'Копирай линка и го прати на колегата сам.',
} as const;
