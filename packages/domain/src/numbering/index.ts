// numbering: the numbers of the documents a company issues (ADR-0001). Pure: no database and no network.
export {
  FIRST_NUMBER,
  VOIDED_NUMBER_REASON,
  changeNumber,
  gapsOf,
  issueDateRefusal,
  nextNumber,
  startsSequence,
  voidNumber,
  type NumberChange,
  type NumberGap,
  type NumberRefusal,
  type NumberVoiding,
  type NumberWarning,
  type SequenceNumber,
  type VoidedNumberDocument,
} from './numbering.ts';
