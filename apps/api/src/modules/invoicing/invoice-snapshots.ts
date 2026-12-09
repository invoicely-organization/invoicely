import { z } from 'zod';

// What an issued document keeps of its two sides (ADR-003 §7 `counterparty_snapshot`, `issuer_snapshot`): read back
// from the jsonb of the document with these schemas. The snapshot of a counterparty holds more (the whole
// CounterpartySnapshot of module counterparties); an invoice reads the part it prints.
export const partySnapshotSchema = z.object({
  name: z.string(),
  eik: z.string().nullable(),
  vatNumber: z.string().nullable(),
  street: z.string().nullable(),
  streetNumber: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
});
export type PartySnapshot = z.infer<typeof partySnapshotSchema>;

// The company with the bank account the document is paid to; both null without an account.
export const issuerSnapshotSchema = partySnapshotSchema.extend({
  iban: z.string().nullable(),
  bankName: z.string().nullable(),
});
export type IssuerSnapshot = z.infer<typeof issuerSnapshotSchema>;
