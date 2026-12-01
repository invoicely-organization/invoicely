// Texts of "Покани" (ADR-001 "14. Текстове и език"); INV-85 К1, К2.
export const teamInviteTexts = {
  invite: 'Покани',
  email: 'Имейл',
  required: 'Задължително поле',
  invalidEmail: 'Невалиден имейл',
  link: 'Линк на поканата',
  linkFor: (email: string) => `Поканата за ${email} е готова`,
  copyLink: 'Копирай линка',
  copied: 'Линкът е копиран',
  notCopied: 'Линкът не се копира. Маркирай го и го копирай на ръка.',
  validUntil: (date: string) => `Важи до ${date}`,
  sendYourself: 'Копирай линка и го прати на колегата сам. Показваме го само сега.',
  notInvited: 'Поканата не е създадена. Опитай пак.',
} as const;
