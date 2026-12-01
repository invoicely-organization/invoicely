// entities/sequence: the number sequences of a company (INV-160, INV-161; ADR-009): the query of GET /sequences, its
// key, the labels of the kinds and how a sequence with its start number set is shown.
export { isStartNumberSet, sequenceKeys, useSequences } from './sequence-queries';
export type { NumberSequence, SequenceKind, SequenceList } from './sequence-queries';
export { SequenceStatus } from './sequence-status';
export { sequenceTexts } from './texts';
