import { type ExpenseScanner, type ScanInput, type ScanPage, type ScanResult, type ScannedDocument, unreadDocument } from './expense-scanner.js';
import { FUTUREX_SAMPLES_DIR, SAMPLES_DIR, type SampleFile, rateLinesOf, readSamples, sha256OfSample } from './sample-files.js';

// The scanner of local work (EXPENSE_SCANNER=samples), never on by default and never on staging or in production: it
// asks no model. For a sample file of the repo (known by the sha256 of its bytes) it answers what the file holds, as a
// scan that read it well would: the cash receipt is not an invoice, the empty page is no document and gives nothing, the smudged number is
// left empty with the two values it may be. It gives the place of every field the sample knows the place of, in pixels
// of the image of its page, as a scan would; the cash receipt has no places. For any other file it fails, as a model that does not answer, so the
// failed scan can be seen in the running app too.

type Box = ScannedDocument['number']['box'];
const read = <Value>(value: Value, box: Box = null) => ({ value, box, note: null });
const NOTHING = { value: null, box: null, note: null };
const blankToNull = (text: string, box: Box = null) => (text === '' ? NOTHING : read(text, box));

export const SAMPLE_SMUDGED_NOTE = 'Една цифра от номера е зацапана и не се чете. Избери номера или го попълни по снимката.';

// `image`: the image of the first page of the document, the sheet its places are on; undefined: it has none.
function documentOf(sample: SampleFile['documents'][number], pages: readonly number[], image: ScanPage | undefined): ScannedDocument {
  const receipt = sample.kind === 'receipt';
  // The place of a field of the form: from the units of the sheet to pixels of the image of the page.
  const at = (field: string): Box => {
    const place = sample.places?.fields[field];
    if (place === undefined || sample.places === undefined || image === undefined) return null;
    const across = image.width / sample.places.sheet.width;
    const down = image.height / sample.places.sheet.height;
    return { page: image.pageNumber, x: Math.round(place.x * across), y: Math.round(place.y * down), width: Math.round(place.width * across), height: Math.round(place.height * down) };
  };
  const smudged = sample.smudged?.includes('number') === true;
  // The other value a smudged digit may be: the true number with its last but one digit as 7.
  const other = `${sample.number.slice(0, -2)}7${sample.number.slice(-1)}`;
  return {
    ...unreadDocument(pages, ''),
    kind: receipt ? NOTHING : read(sample.kind === 'receipt' ? 'invoice' : sample.kind, at('kind')),
    number: smudged ? { value: null, box: at('number'), note: SAMPLE_SMUDGED_NOTE, options: [sample.number, other] } : read(sample.number, at('number')),
    issueDate: read(sample.issueDate, at('issueDate')),
    taxEventDate: read(sample.issueDate, at('taxEventDate')),
    supplier: {
      name: read(sample.supplier.name, at('supplierName')),
      eik: blankToNull(sample.supplier.eik, at('supplierEik')),
      vatNumber: blankToNull(sample.supplier.vatNumber, at('supplierVatNumber')),
      country: read(sample.supplier.country),
      address: blankToNull(sample.supplier.address),
      street: blankToNull(sample.supplier.street),
      streetNumber: blankToNull(sample.supplier.streetNumber),
      city: blankToNull(sample.supplier.city),
      postalCode: blankToNull(sample.supplier.postalCode),
      region: blankToNull(sample.supplier.region),
      iban: NOTHING,
    },
    recipient: { name: blankToNull(sample.buyer.name), eik: blankToNull(sample.buyer.eik), vatNumber: blankToNull(sample.buyer.vatNumber) },
    currency: read(sample.currency),
    rateLines: rateLinesOf(sample).map((line, place) => ({ treatment: read(line.treatment), netCents: read(line.netCents, at(`line-${place}-net`)), vatCents: read(line.vatCents, at(`line-${place}-vat`)) })),
    grossCents: read(sample.grossCents, at('gross')),
    description: read(sample.lines[0]?.description ?? '', at('description')),
    note: null,
    notInvoice: receipt ? 'касова бележка' : null,
  };
}

export class SamplesScanner implements ExpenseScanner {
  private known: Promise<Map<string, SampleFile>> | null = null;

  // The folders of the sample files: the fourteen samples and the documents of „Фючър Екс“, the company of the seed.
  constructor(private readonly dirs: readonly string[] = [SAMPLES_DIR, FUTUREX_SAMPLES_DIR]) {}

  private samples(): Promise<Map<string, SampleFile>> {
    const of = async (dir: string) => Promise.all((await readSamples(dir)).map(async (sample) => [await sha256OfSample(dir, sample.file), sample] as const));
    this.known ??= Promise.all(this.dirs.map(of)).then((known) => new Map(known.flat()));
    return this.known;
  }

  async scan(input: ScanInput): Promise<ScanResult> {
    const sample = (await this.samples()).get(input.file.sha256);
    if (sample === undefined) throw new Error('The scanner of local work knows only the sample files of the repo');
    const all = input.pages.map((page) => page.pageNumber);
    if (sample.documents.length === 0) return { documents: [{ ...unreadDocument(all, ''), note: null, notInvoice: 'празна страница' }] };
    return {
      documents: sample.documents.map((document) => {
        const pages = document.pages ?? all;
        return documentOf(document, pages, input.pages.find((page) => page.pageNumber === (pages[0] ?? 1)));
      }),
    };
  }
}
