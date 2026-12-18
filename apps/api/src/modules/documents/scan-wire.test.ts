// The request to Claude and its answer, without Claude: the JSON schema that is sent is held to the documented limits
// of structured outputs, the answer of the model becomes the result of a scan, and the scanner is run against a fake
// of the Messages API to see what it sends and how it takes a refusal and a cut answer.
import { afterEach, describe, expect, test } from 'vitest';
import { ClaudeScanner } from './claude-scanner.ts';
import { type ScanInput, ScanRefusedError } from './expense-scanner.ts';
import { type FakeAnswer, type FakeMessagesApi, startFakeMessagesApi } from './messages-api.fake.ts';
import { SCAN_PROMPT } from './scan-prompt.ts';
import { SCAN_OUTPUT_SCHEMA, type WireScan, centsOf, scanResultOf, wireScanSchema } from './scan-wire.ts';

type Json = { readonly [key: string]: unknown };
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

// Every schema object inside `schema`, with where it is.
function* schemasOf(schema: unknown, path = '#'): Generator<[string, Json]> {
  if (!isObject(schema)) return;
  yield [path, schema];
  for (const [name, property] of Object.entries(isObject(schema['properties']) ? schema['properties'] : {})) yield* schemasOf(property, `${path}/properties/${name}`);
  yield* schemasOf(schema['items'], `${path}/items`);
  for (const [name, definition] of Object.entries(isObject(schema['$defs']) ? schema['$defs'] : {})) yield* schemasOf(definition, `${path}/$defs/${name}`);
}

// The smallest answer the schema allows: what a model that read nothing would give.
function emptyOf(schema: unknown, root: Json): unknown {
  if (!isObject(schema)) throw new Error('not a schema');
  if (typeof schema['$ref'] === 'string') return emptyOf((root['$defs'] as Json)[schema['$ref'].replace('#/$defs/', '')], root);
  if (Array.isArray(schema['enum'])) return schema['enum'][0];
  switch (schema['type']) {
    case 'object':
      return Object.fromEntries(Object.entries(schema['properties'] as Json).map(([name, property]) => [name, emptyOf(property, root)]));
    case 'array':
      return schema['minItems'] === 1 ? [emptyOf(schema['items'], root)] : [];
    case 'string':
      return '';
    case 'integer':
      return 0;
    default:
      throw new Error(`a type the test does not know: ${String(schema['type'])}`);
  }
}

describe('the JSON schema of the answer, by the limits of structured outputs', () => {
  const all = [...schemasOf(SCAN_OUTPUT_SCHEMA)];

  test('only what structured outputs support: no unions, no limits on numbers, texts or lists, no patterns', () => {
    // „JSON Schema limitations“: the keywords a schema may have here. `anyOf`, `allOf`, `format`, `pattern`, `const` and
    // `default` are supported too, and are not used.
    const allowed = ['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'description', 'minItems', '$ref', '$defs'];
    for (const [path, schema] of all) {
      expect(Object.keys(schema).filter((key) => !allowed.includes(key)), path).toEqual([]);
      // A type is one type: a list of types is a union.
      if ('type' in schema) expect(['object', 'array', 'string', 'integer'], path).toContain(schema['type']);
      if ('minItems' in schema) expect([0, 1], path).toContain(schema['minItems']);
      if ('enum' in schema) expect((schema['enum'] as unknown[]).every((value) => typeof value === 'string'), path).toBe(true);
    }
  });

  test('every object closes its keys and requires every one: 0 of the 24 optional parameters and 0 of the 16 unions', () => {
    const objects = all.filter(([, schema]) => schema['type'] === 'object');
    expect(objects.length).toBeGreaterThan(0);
    for (const [path, schema] of objects) {
      expect(schema['additionalProperties'], path).toBe(false);
      expect(schema['required'], path).toEqual(Object.keys(schema['properties'] as Json));
    }
  });

  test('a reference points inside the schema, to a definition that refers to nothing: no recursion', () => {
    const definitions = SCAN_OUTPUT_SCHEMA.$defs as Json;
    const references = all.filter(([, schema]) => '$ref' in schema);
    expect(references.length).toBeGreaterThan(0);
    for (const [path, schema] of references) {
      expect(Object.keys(schema), path).toEqual(['$ref']);
      const name = String(schema['$ref']).replace('#/$defs/', '');
      expect(Object.keys(definitions), path).toContain(name);
      expect([...schemasOf(definitions[name])].some(([, inner]) => '$ref' in inner), path).toBe(false);
    }
  });

  test('enum values do not differ only by their case: the API does not hold the case', () => {
    for (const [path, schema] of all.filter(([, one]) => 'enum' in one)) {
      const values = (schema['enum'] as string[]).map((value) => value.toLowerCase());
      expect(new Set(values).size, path).toBe(values.length);
    }
  });

  test('the schema that is sent and the check of the answer in the code are one shape', () => {
    const empty = emptyOf(SCAN_OUTPUT_SCHEMA, SCAN_OUTPUT_SCHEMA);
    // Nothing is stripped (the code knows every key the schema has) and nothing is missing (the schema has every key
    // the code asks for).
    expect(wireScanSchema.parse(empty)).toEqual(empty);
  });

  test('the fixed part of the request is long enough to be cached: over 512 tokens for Claude Haiku 5.5', () => {
    // A token is at most a few characters; 6 000 characters of Cyrillic are far over 512 tokens.
    expect(SCAN_PROMPT.length).toBeGreaterThan(6000);
  });
});

test('a sum as a document prints it, in cents', () => {
  expect(['238.20', '1234.56', '1 234,56', '1,234.56', '1.234,56', '60', '0.00', '-12.5', '7,00'].map(centsOf)).toEqual([23820, 123456, 123456, 123456, 123456, 6000, 0, -1250, 700]);
  expect(['', 'сто лева', '12.345.6', '1,2,3', '12.3456'].map(centsOf)).toEqual([null, null, null, null, null]);
});

const NO_FIELD = { value: '', page: 0, x: 0, y: 0, width: 0, height: 0, note: '', options: [] as string[] };
const read = (value: string, box?: { page: number; x: number; y: number; width: number; height: number }) => ({ ...NO_FIELD, value, ...(box ?? {}) });

// „Хотел Рила“ as the model answers: the night at 9% and the dinner at 20%, 238,20 in all.
const HOTEL: WireScan['documents'][number] = {
  pages: [1],
  document_type: 'invoice',
  document_type_name: '',
  number: read('0000004512', { page: 1, x: 900, y: 120, width: 240, height: 36 }),
  issue_date: read('2026-12-10'),
  tax_event_date: read('2026-12-10'),
  due_date: NO_FIELD,
  supplier_name: read('Хотел Рила АД'),
  supplier_eik: read('175074752'),
  supplier_vat_number: read('BG175074752'),
  supplier_country: read('BG'),
  supplier_address: read('гр. Рила, ул. „Спортна“ 2'),
  supplier_street: read('ул. „Спортна“'),
  supplier_street_number: read('2'),
  supplier_city: read('Рила'),
  supplier_postal_code: NO_FIELD,
  supplier_region: NO_FIELD,
  supplier_iban: NO_FIELD,
  recipient_name: read('Фючър Екс ЕООД'),
  recipient_eik: read('206450255'),
  recipient_vat_number: read('BG206450255'),
  currency: read('EUR'),
  total: read('238.20'),
  corrected_invoice_number: NO_FIELD,
  corrected_invoice_date: NO_FIELD,
  description: read('Хотел'),
  vat_lines: [
    { treatment: 'vat_9', base: read('180.00'), vat: read('16.20') },
    { treatment: 'vat_20', base: read('35.00'), vat: read('7.00') },
  ],
  note: '',
};
const PAGE = { pageNumber: 1, bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), mime: 'image/jpeg', width: 1624, height: 2296 };

describe('the answer of the model as the result of a scan', () => {
  test('the hotel: the sums in cents, the treatments by the codes of the reference table, the place of the number on its page', () => {
    const [hotel] = scanResultOf({ documents: [HOTEL] }, [PAGE]).documents;
    expect(hotel?.kind.value).toBe('invoice');
    expect(hotel?.notInvoice).toBeNull();
    expect(hotel?.number).toEqual({ value: '0000004512', box: { page: 1, x: 900, y: 120, width: 240, height: 36 }, note: null });
    expect(hotel?.rateLines.map((line) => [line.treatment.value, line.netCents.value, line.vatCents.value])).toEqual([
      ['expense_reduced_9', 18000, 1620],
      ['expense_standard_20', 3500, 700],
    ]);
    expect(hotel?.grossCents.value).toBe(23820);
    // Nothing in the document: no value, no place, no note.
    expect(hotel?.dueDate).toEqual({ value: null, box: null, note: null });
  });

  test('a smudged digit keeps its two values; a sum that is no number is not taken, and that is said; a place is kept inside its page', () => {
    const [document] = scanResultOf(
      {
        documents: [
          {
            ...HOTEL,
            number: { ...read('0000002318', { page: 1, x: 1500, y: 2200, width: 400, height: 200 }), note: 'Една цифра е размазана', options: ['0000002318', '0000002378'] },
            total: read('двеста'),
            issue_date: read('2026-12-10', { page: 3, x: 10, y: 10, width: 50, height: 20 }),
          },
        ],
      },
      [PAGE],
    ).documents;
    expect(document?.number).toEqual({ value: '0000002318', box: { page: 1, x: 1500, y: 2200, width: 124, height: 96 }, note: 'Една цифра е размазана', options: ['0000002318', '0000002378'] });
    expect(document?.grossCents).toEqual({ value: null, box: null, note: 'Сумата „двеста“ не се чете като число. Попълни я по снимката.' });
    // Page 3 was not sent: the place is not kept, the value is.
    expect(document?.issueDate).toEqual({ value: '2026-12-10', box: null, note: null });
  });

  test('the values a sum is chosen from are in cents, as the sum itself; one that is no sum is dropped', () => {
    const total = { ...read('238.20'), note: 'Втората цифра е размазана', options: ['238.20', '288,20', 'двеста'] };
    const [document] = scanResultOf({ documents: [{ ...HOTEL, total }] }, [PAGE]).documents;
    expect(document?.grossCents).toEqual({ value: 23820, box: null, note: 'Втората цифра е размазана', options: [23820, 28820] });
  });

  test('a cash receipt is not an invoice: it is named; pages that were not sent are not its own', () => {
    const [receipt] = scanResultOf({ documents: [{ ...HOTEL, pages: [0, 1, 7], document_type: 'other', document_type_name: 'касова бележка' }] }, [PAGE]).documents;
    expect([receipt?.kind.value, receipt?.notInvoice, receipt?.pages]).toEqual([null, 'касова бележка', [1]]);
  });

  test('the address of the supplier is taken in the parts the model gave, next to the line as printed; a part it gave none of is empty', () => {
    const [hotel] = scanResultOf({ documents: [HOTEL] }, [PAGE]).documents;
    const { address, street, streetNumber, city, postalCode, region } = hotel?.supplier ?? {};
    expect([address?.value, street?.value, streetNumber?.value, city?.value, postalCode?.value, region?.value]).toEqual(['гр. Рила, ул. „Спортна“ 2', 'ул. „Спортна“', '2', 'Рила', null, null]);
  });

  test('a kind the model cannot tell is no kind, with why as its note, and a currency it did not read is none: neither is taken for the usual one', () => {
    const [vague] = scanResultOf({ documents: [{ ...HOTEL, document_type: 'unclear', document_type_name: 'Заглавието е отрязано', currency: { ...NO_FIELD, note: 'До сумите не е отпечатана валута' } }] }, [PAGE]).documents;
    expect(vague?.kind).toEqual({ value: null, box: null, note: 'Заглавието е отрязано' });
    // Not „не е фактура“: the document is one, of a kind a person chooses.
    expect(vague?.notInvoice).toBeNull();
    expect(vague?.currency).toEqual({ value: null, box: null, note: 'До сумите не е отпечатана валута' });
  });

  test('the case of an enum value is not held by the API: „Invoice“ is an invoice', () => {
    const parsed = wireScanSchema.parse({ documents: [{ ...HOTEL, document_type: 'Invoice', vat_lines: [{ treatment: 'VAT_20', base: read('35.00'), vat: read('7.00') }] }] });
    expect([parsed.documents[0]?.document_type, parsed.documents[0]?.vat_lines[0]?.treatment]).toEqual(['invoice', 'vat_20']);
  });
});

describe('the scanner against a fake of the Messages API', () => {
  let api: FakeMessagesApi | null = null;
  afterEach(async () => {
    await api?.close();
    api = null;
  });
  const INPUT: ScanInput = { pages: [PAGE], pageCount: 1, company: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' }, file: { sha256: 'a'.repeat(64) } };
  const scannerOf = async (answer: FakeAnswer): Promise<ClaudeScanner> => {
    api = await startFakeMessagesApi(() => answer);
    return new ClaudeScanner({ apiKey: 'test-key', model: 'claude-haiku-5-5', baseURL: api.url });
  };

  test('the request: the model of the setting, the schema, the fixed part cached, each page as an image after its number; the answer comes after the thinking', async () => {
    const scanner = await scannerOf({ json: { documents: [HOTEL] } });
    const result = await scanner.scan(INPUT);
    expect(result.documents[0]?.grossCents.value).toBe(23820);

    const [body] = api?.requests ?? [];
    expect(api?.keys).toEqual(['test-key']);
    expect(body).toMatchObject({
      model: 'claude-haiku-5-5',
      stream: true,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: JSON.parse(JSON.stringify(SCAN_OUTPUT_SCHEMA)) } },
      system: [{ type: 'text', text: SCAN_PROMPT, cache_control: { type: 'ephemeral' } }],
    });
    // What Claude Haiku 5.5 refuses is not sent: no sampling settings, no prefilled answer, no fallbacks.
    expect(Object.keys(body ?? {}).sort()).toEqual(['max_tokens', 'messages', 'model', 'output_config', 'stream', 'system', 'thinking']);
    const messages = body?.['messages'] as { role: string; content: Json[] }[];
    expect(messages.map((message) => message.role)).toEqual(['user']);
    const content = messages[0]?.content ?? [];
    expect(content.map((block) => block['type'])).toEqual(['text', 'text', 'image', 'text']);
    expect(content[0]?.['text']).toBe('Фирмата, която е качила файла (получателят):\nНаименование: Фючър Екс ЕООД\nЕИК: 206450255\nДДС номер: BG206450255\n\nФайлът има 1 страница.');
    expect(content[1]?.['text']).toBe('Страница 1 (ширина 1624 px, височина 2296 px):');
    expect(content[2]?.['source']).toEqual({ type: 'base64', media_type: 'image/jpeg', data: Buffer.from(PAGE.bytes).toString('base64') });
    // The sha256 of the file is for a scanner of local work: it is not sent.
    expect(JSON.stringify(body)).not.toContain('a'.repeat(64));
  });

  test('a model that refuses: the scan is refused, and is not tried again', async () => {
    const scanner = await scannerOf({ stopReason: 'refusal', refusalCategory: 'general_harms' });
    await expect(scanner.scan(INPUT)).rejects.toBeInstanceOf(ScanRefusedError);
    expect(api?.requests).toHaveLength(1);
  });

  test('an answer cut at the limit of tokens, and one that is not by the schema, are not used', async () => {
    await expect((await scannerOf({ json: { documents: [HOTEL] }, stopReason: 'max_tokens' })).scan(INPUT)).rejects.toThrow('The scan did not end: max_tokens');
    await api?.close();
    await expect((await scannerOf({ json: { documents: [] } })).scan(INPUT)).rejects.toThrow();
  });
});
