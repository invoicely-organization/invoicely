// Texts of the registration form (ADR-001 "14. Текстове и език"); INV-80 К1, К2.
export const registrationTexts = {
  name: 'Име',
  email: 'Имейл',
  password: 'Парола',
  submit: 'Регистрирай се',
  required: 'Задължително поле',
  max200: 'До 200 знака',
  invalidEmail: 'Невалиден имейл',
  min8: 'Поне 8 знака',
  sent: (email: string) => `Пратихме ти писмо на ${email}. Потвърди имейла и влез.`,
  unavailable: 'Регистрацията не работи в момента. Опитай пак.',
} as const;
