import { Injectable } from '@nestjs/common';
import { sofiaDate } from '@invoicely/domain/calendar';
import {
  type NumberSequence,
  SEQUENCE_KINDS,
  type SequenceKind,
  type SetStartNumber,
  START_NUMBER_REQUIRED_MESSAGE,
  startNumberAlreadySetMessage,
  startNumberTooLowMessage,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { sequenceOf } from './invoicing.queries.js';
import * as repository from './invoicing.repository.js';

// The message of a 409 VERSION_CONFLICT of a sequence, the one the mocks of INV-160 answer.
const VERSION_CONFLICT_MESSAGE = 'Поредицата е променена от друг. Виж текущите данни и опитай пак.';

// The day in Bulgaria as a message shows it: "01.12.2026".
function bgDay(at: Date): string {
  const [year, month, day] = sofiaDate(at).split('-');
  return `${day}.${month}.${year}`;
}

function versionConflict(current: NumberSequence): AppError {
  return new AppError({ code: 'VERSION_CONFLICT', status: 409, message: VERSION_CONFLICT_MESSAGE, details: { current } });
}

// The number sequences of a company (INV-162; ADR-009): the only writer of number_sequences and issued_numbers
// (ADR-011). The counter of a sequence is in the database, is taken under a lock and never goes back.
@Injectable()
export class InvoicingService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  // GET /companies/{companyId}/sequences: the three sequences in the order of SEQUENCE_KINDS (К1); a sequence with no
  // row is answered as not set, and nothing is written.
  async list(user: AuthUser, companyId: string): Promise<{ items: NumberSequence[]; nextCursor: null }> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const rows = await repository.listSequences(tx);
      const items = SEQUENCE_KINDS.map((kind) => sequenceOf(kind, rows.find((row) => row.kind === kind) ?? null));
      return { items, nextCursor: null };
    });
  }

  // PATCH /companies/{companyId}/sequences/{kind}: sets the start number, once (ADR-009 §4; К2, К3), with the version
  // the user saw (ADR-002 §8) and only above every number the sequence knows (К4). The first document gets it.
  async setStartNumber(
    user: AuthUser,
    companyId: string,
    kind: SequenceKind,
    input: SetStartNumber,
  ): Promise<NumberSequence> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      await repository.lockSequence(tx, kind);
      const row = await repository.findSequence(tx, kind);
      const current = sequenceOf(kind, row);
      if (row !== null && row.startNumberSetAt !== null) {
        const message = startNumberAlreadySetMessage(bgDay(row.startNumberSetAt));
        throw new AppError({ code: 'START_NUMBER_ALREADY_SET', status: 409, message });
      }
      if (current.version !== input.version) throw versionConflict(current);
      const startNumber = Number(input.startNumber);
      if (current.lastNumber !== null && startNumber <= Number(current.lastNumber)) {
        const message = startNumberTooLowMessage(current.lastNumber);
        throw new AppError({ code: 'START_NUMBER_TOO_LOW', status: 422, message });
      }
      const id = row?.id ?? uuidV7(at.getTime());
      if (row === null) {
        await repository.insertStartedSequence(tx, { id, kind, startNumber, at });
      } else if (!(await repository.startSequence(tx, { id, version: row.version, startNumber, at }))) {
        throw versionConflict(current);
      }
      const started = sequenceOf(kind, await repository.findSequence(tx, kind));
      if (started.nextNumber !== null) {
        await repository.recordStartNumberSet(tx, { sequenceId: id, kind, startNumber: started.nextNumber });
      }
      return started;
    });
  }

  // The next number of the sequence, as 10 digits (ADR-009 §2; К7, К8). Called only by the issuing of a document, in
  // its transaction: when that fails, the number is given back. Without a start number: 422 START_NUMBER_REQUIRED.
  async takeNumber(tx: CompanyTx, kind: SequenceKind): Promise<string> {
    const number = await repository.takeNextNumber(tx, kind, this.clock.now());
    if (number === null) {
      throw new AppError({ code: 'START_NUMBER_REQUIRED', status: 422, message: START_NUMBER_REQUIRED_MESSAGE });
    }
    return number;
  }
}
