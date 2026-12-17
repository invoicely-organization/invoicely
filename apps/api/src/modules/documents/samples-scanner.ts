import { type ExpenseScanner, type ScanInput, type ScanResult, type ScannedDocument, unreadDocument } from './expense-scanner.js';
import { SAMPLES_DIR, type SampleFile, rateLinesOf, readSamples, sha256OfSample } from './sample-files.js';

// The scanner of local work (EXPENSE_SCANNER=samples), never on by default and never on staging or in production: it
// asks no model. For a sample file of the repo (known by the sha256 of its bytes) it answers what the file holds, as a
// scan that read it well would: the cash receipt is not an invoice, the empty page is no document and gives nothing, the smudged number is
// left empty with the two values it may be. For any other file it fails, as a model that does not answer, so the
// failed scan can be seen in the running app too.

const read = <Value>(value: Value) => ({ value, box: null, note: null });
const NOTHING = { value: null, box: null, note: null };
const blankToNull = (text: string) => (text === '' ? NOTHING : read(text));

export const SAMPLE_SMUDGED_NOTE = 'Една цифра от номера е зацапана и не се чете. Избери номера или го попълни по снимката.';

function documentOf(sample: SampleFile['documents'][number], pages: readonly number[]): ScannedDocument {
  const receipt = sample.kind === 'receipt';
  const smudged = sample.smudged?.includes('number') === true;
  // The other value a smudged digit may be: the true number with its last but one digit as 7.
  const other = `${sample.number.slice(0, -2)}7${sample.number.slice(-1)}`;
  return {
    ...unreadDocument(pages, ''),
    kind: receipt ? NOTHING : read(sample.kind === 'receipt' ? 'invoice' : sample.kind),
    number: smudged ? { value: null, box: null, note: SAMPLE_SMUDGED_NOTE, options: [sample.number, other] } : read(sample.number),
    issueDate: read(sample.issueDate),
    taxEventDate: read(sample.issueDate),
    supplier: {
      name: read(sample.supplier.name),
      eik: blankToNull(sample.supplier.eik),
      vatNumber: blankToNull(sample.supplier.vatNumber),
      country: read(sample.supplier.country),
      address: NOTHING,
      iban: NOTHING,
    },
    recipient: { name: blankToNull(sample.buyer.name), eik: blankToNull(sample.buyer.eik), vatNumber: blankToNull(sample.buyer.vatNumber) },
    currency: read(sample.currency),
    rateLines: rateLinesOf(sample).map((line) => ({ treatment: read(line.treatment), netCents: read(line.netCents), vatCents: read(line.vatCents) })),
    grossCents: read(sample.grossCents),
    description: read(sample.lines[0]?.description ?? ''),
    note: null,
    notInvoice: receipt ? 'касова бележка' : null,
  };
}

export class SamplesScanner implements ExpenseScanner {
  private known: Promise<Map<string, SampleFile>> | null = null;

  constructor(private readonly dir: string = SAMPLES_DIR) {}

  private samples(): Promise<Map<string, SampleFile>> {
    this.known ??= readSamples(this.dir).then(async (samples) => new Map(await Promise.all(samples.map(async (sample) => [await sha256OfSample(this.dir, sample.file), sample] as const))));
    return this.known;
  }

  async scan(input: ScanInput): Promise<ScanResult> {
    const sample = (await this.samples()).get(input.file.sha256);
    if (sample === undefined) throw new Error('The scanner of local work knows only the sample files of the repo');
    const all = input.pages.map((page) => page.pageNumber);
    if (sample.documents.length === 0) return { documents: [{ ...unreadDocument(all, ''), note: null, notInvoice: 'празна страница' }] };
    return { documents: sample.documents.map((document) => documentOf(document, document.pages ?? all)) };
  }
}
