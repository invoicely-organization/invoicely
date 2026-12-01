// Texts of the frame around the screens after login (ADR-001 "14. Текстове и език").
export const appLayoutTexts = {
  product: 'Invoicely',
  accountMenu: 'Профил',
  // INV-80 К4; since INV-109 К21 a row of the menu of the avatar that leads to „Кантора“.
  workspace: (name: string) => `Кантора: ${name}`,
} as const;
