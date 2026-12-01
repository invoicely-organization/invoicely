// Texts of the frame around the screens after login (ADR-001 "14. Текстове и език").
export const appLayoutTexts = {
  product: 'Invoicely',
  accountMenu: 'Профил',
  // INV-80 К4: the workspace the user works in.
  workspace: (name: string) => `Кантора: ${name}`,
} as const;
