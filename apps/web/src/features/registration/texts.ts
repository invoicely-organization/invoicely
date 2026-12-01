// Texts of the registration form (ADR-001 "14. Текстове и език"); INV-80 К1, К2; INV-211 К1: the button.
export const registrationTexts = {
  name: 'Име',
  email: 'Имейл',
  password: 'Парола',
  submit: 'Създай профил',
  required: 'Задължително поле',
  max200: 'До 200 знака',
  invalidEmail: 'Невалиден имейл',
  min8: 'Поне 8 знака',
  sent: (email: string) => `Пратихме ти писмо на ${email}. Потвърди имейла и влез.`,
  unavailable: 'Регистрацията не работи в момента. Опитай пак.',
} as const;
