// numbering: the numbers of the documents a company issues (ADR-0001). Pure: no database and no network.
export {
  FIRST_NUMBER,
  changeNumber,
  gapsOf,
  issueDateRefusal,
  nextNumber,
  startsSequence,
  type NumberChange,
  type NumberGap,
  type NumberRefusal,
  type NumberWarning,
  type SequenceNumber,
} from './numbering.ts';
