// The fourteen sample documents, the one source of both the files and samples.json. The numbers, dates, sums and names are
// binding (the tests of the scanning are written on them): never change them. The EIKs are made up, with a valid check
// digit; the addresses are „ул. „Тестова““ with a number.
import type { ReadableSample, SampleLine, SampleParty, SampleSupplier } from './schema.ts';

// A party as the document prints it: the values of samples.json plus the address.
type PrintedParty = SampleParty & { address: string };
// A supplier prints all samples.json keeps of it: its address is there too, on one line and in parts.
type PrintedSupplier = SampleSupplier;

/** An address in a Bulgarian town as the samples print it, „гр. София, ул. „Тестова“ 1“, with the parts it is made of. */
export const bgAddress = (city: string, street: string, streetNumber: string) => ({ address: `гр. ${city}, ${street} ${streetNumber}`, street, streetNumber, city, postalCode: '', region: '' });

// A line as the document prints it: the values of samples.json plus the unit.
type PrintedLine = SampleLine & { unit: string };

export type InvoiceSample = {
  layout: 'invoice-bg' | 'invoice-en';
  file: string;
  copy: boolean;
  values: Omit<ReadableSample, 'file' | 'supplier' | 'buyer' | 'lines'> & {
    supplier: PrintedSupplier;
    buyer: PrintedParty;
    lines: PrintedLine[];
  };
  payment: string;
};

export type ReceiptSample = {
  layout: 'receipt';
  file: string;
  values: InvoiceSample['values'];
  time: string;
  // The gross prices of each line, as a receipt prints them (in the order of the lines).
  grossLines: Array<{ unitCents: number; totalCents: number }>;
};

export type BlankSample = { layout: 'blank'; file: string };

// An invoice as a photo (a PNG), with a smudge over one digit of its number: the digit at `smudgedDigit`, from 0.
export type PhotoSample = { layout: 'photo'; file: string; values: InvoiceSample['values']; payment: string; smudgedDigit: number };

// Several invoices scanned into one PDF, a page each.
export type ScanOfSeveralSample = { layout: 'invoices-bg'; file: string; title: string; documents: Array<Omit<InvoiceSample, 'file' | 'layout'>> };

export type SampleDocument = InvoiceSample | ReceiptSample | BlankSample | PhotoSample | ScanOfSeveralSample;

// The paths of the two faces of the Cyrillic font the files are drawn with.
export type SampleFonts = { regular: string; bold: string };

// Where the fields of a document are on its sheet: `sheet` is the size of the sheet in the units the places are in
// (points of a PDF, pixels of a picture), `fields` a rectangle for each field of the form of an expense that the sheet
// prints (`number`, `supplierName`, `line-0-net`, `gross`). The scanner of local work gives them as a scan would.
export type SamplePlaces = { sheet: { width: number; height: number }; fields: Record<string, { x: number; y: number; width: number; height: number }> };

export const FOOTER ='Примерен документ за тестове. Данните са измислени.';

// The company of the samples.
const PRIMERNA: PrintedSupplier = {
  name: 'Примерна Фирма ЕООД',
  eik: '999000113',
  vatNumber: 'BG999000113',
  country: 'BG',
  ...bgAddress('София', 'ул. „Тестова“', '1'),
};

function asBuyer(p: PrintedSupplier): PrintedParty {
  return { name: p.name, eik: p.eik, vatNumber: p.vatNumber, address: p.address };
}

const TELEKOM: PrintedSupplier = {
  name: 'Телеком Тест ЕАД',
  eik: '999000214',
  vatNumber: 'BG999000214',
  country: 'BG',
  ...bgAddress('София', 'ул. „Тестова“', '14'),
};

const GORIVO: PrintedSupplier = {
  name: 'Гориво Тест ООД',
  eik: '999000227',
  vatNumber: 'BG999000227',
  country: 'BG',
  ...bgAddress('Пловдив', 'ул. „Тестова“', '27'),
};

const OFIS: PrintedSupplier = {
  name: 'Офис Тест ООД',
  eik: '999000234',
  vatNumber: 'BG999000234',
  country: 'BG',
  ...bgAddress('Варна', 'ул. „Тестова“', '34'),
};

const USLUGI: PrintedSupplier = {
  name: 'Услуги Тест ЕООД',
  eik: '999000316',
  vatNumber: '',
  country: 'BG',
  ...bgAddress('Бургас', 'ул. „Тестова“', '16'),
};

const MAGAZIN: PrintedSupplier = {
  name: 'Магазин Тест ЕООД',
  eik: '999000241',
  vatNumber: 'BG999000241',
  country: 'BG',
  ...bgAddress('София', 'ул. „Тестова“', '41'),
};

const SOFTWARE: PrintedSupplier = {
  name: 'Software Test GmbH',
  eik: '',
  vatNumber: 'DE999000111',
  country: 'DE',
  address: 'Teststrasse 11, 10115 Berlin, Germany',
  street: 'Teststrasse',
  streetNumber: '11',
  city: 'Berlin',
  postalCode: '10115',
  region: '',
};

const HOTEL: PrintedSupplier = {
  name: 'Хотел Тест АД',
  eik: '999000412',
  vatNumber: 'BG999000412',
  country: 'BG',
  ...bgAddress('Банско', 'ул. „Тестова“', '12'),
};

const RESTORANT: PrintedSupplier = {
  name: 'Ресторант Тест ООД',
  eik: '999000420',
  vatNumber: 'BG999000420',
  country: 'BG',
  ...bgAddress('София', 'ул. „Тестова“', '20'),
};

const KURIER: PrintedSupplier = {
  name: 'Куриер Тест ООД',
  eik: '999000437',
  vatNumber: 'BG999000437',
  country: 'BG',
  ...bgAddress('Пловдив', 'ул. „Тестова“', '37'),
};

// A supplier from the USA: no ЕИК and no VAT number.
const CLOUD: PrintedSupplier = {
  name: 'Cloud Test Inc.',
  eik: '',
  vatNumber: '',
  country: 'US',
  address: '100 Test Street, Austin, TX 78701, USA',
  street: 'Test Street',
  streetNumber: '100',
  city: 'Austin',
  postalCode: '78701',
  region: 'TX',
};

// The buyer of faktura-drug-kupuvach.pdf: the second company of the seed, not VAT registered.
const VTORA: PrintedParty = {
  name: 'Втора Фирма ООД',
  eik: '999000120',
  vatNumber: '',
  address: 'гр. София, ул. „Тестова“ 2',
};

const KLIENT: PrintedParty = {
  name: 'Клиент Тест ООД',
  eik: '999000323',
  vatNumber: 'BG999000323',
  address: 'гр. Русе, ул. „Тестова“ 23',
};

const BANK_TRANSFER = 'по банков път';

const TELEKOM_VALUES: InvoiceSample['values'] = {
  readable: true,
  kind: 'invoice',
  direction: 'expense',
  number: '0000004512',
  issueDate: '2026-11-24',
  supplier: TELEKOM,
  buyer: asBuyer(PRIMERNA),
  currency: 'EUR',
  lines: [
    {
      description: 'Интернет, ноември 2026',
      unit: 'месец',
      quantity: 1,
      unitPriceCents: 5000,
      netCents: 5000,
      vatRateBp: 2000,
      vatCents: 1000,
    },
  ],
  netCents: 5000,
  vatCents: 1000,
  grossCents: 6000,
  expectedFindings: [],
};

export const SAMPLES: SampleDocument[] = [
  { layout: 'invoice-bg', file: 'faktura-telekom.pdf', copy: false, values: TELEKOM_VALUES, payment: BANK_TRANSFER },
  // The same data, another file: the duplicate of S-58.
  { layout: 'invoice-bg', file: 'faktura-telekom-kopie.pdf', copy: true, values: TELEKOM_VALUES, payment: BANK_TRANSFER },
  {
    layout: 'invoice-bg',
    file: 'faktura-gorivo.pdf',
    copy: false,
    payment: BANK_TRANSFER,
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: '0000078901',
      issueDate: '2026-11-20',
      supplier: GORIVO,
      buyer: asBuyer(PRIMERNA),
      currency: 'EUR',
      lines: [
        { description: 'Дизел', unit: 'л', quantity: 50, unitPriceCents: 160, netCents: 8000, vatRateBp: 2000, vatCents: 1600 },
        { description: 'Бензин', unit: 'л', quantity: 40, unitPriceCents: 150, netCents: 6000, vatRateBp: 2000, vatCents: 1200 },
      ],
      netCents: 14000,
      vatCents: 2800,
      grossCents: 16800,
      expectedFindings: [],
    },
  },
  {
    // The error is on purpose: the lines give 300,00, the printed base is 310,00 (S-59).
    layout: 'invoice-bg',
    file: 'faktura-greshen-sbor.pdf',
    copy: false,
    payment: BANK_TRANSFER,
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: '0000000321',
      issueDate: '2026-11-18',
      supplier: OFIS,
      buyer: asBuyer(PRIMERNA),
      currency: 'EUR',
      lines: [
        { description: 'Хартия за принтер А4', unit: 'пакет', quantity: 10, unitPriceCents: 1000, netCents: 10000, vatRateBp: 2000, vatCents: 2000 },
        { description: 'Тонер касета', unit: 'бр.', quantity: 2, unitPriceCents: 10000, netCents: 20000, vatRateBp: 2000, vatCents: 4000 },
      ],
      netCents: 31000,
      vatCents: 6200,
      grossCents: 37200,
      expectedFindings: ['doc.arithmetic'],
    },
  },
  {
    layout: 'invoice-bg',
    file: 'faktura-drug-kupuvach.pdf',
    copy: false,
    payment: BANK_TRANSFER,
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: '0000078955',
      issueDate: '2026-11-21',
      supplier: GORIVO,
      buyer: VTORA,
      currency: 'EUR',
      lines: [
        { description: 'Дизел', unit: 'л', quantity: 50, unitPriceCents: 200, netCents: 10000, vatRateBp: 2000, vatCents: 2000 },
      ],
      netCents: 10000,
      vatCents: 2000,
      grossCents: 12000,
      expectedFindings: ['doc.wrong-buyer'],
    },
  },
  {
    // An EU invoice in English: reverse charge (ЗДДС чл. 114, ал. 4); its number is valid without 10 digits
    // (ППЗДДС чл. 78, ал. 9), so no finding is expected.
    layout: 'invoice-en',
    file: 'faktura-eu.pdf',
    copy: false,
    payment: 'Bank transfer',
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: 'INV-2026-1187',
      issueDate: '2026-11-15',
      supplier: SOFTWARE,
      buyer: { ...asBuyer(PRIMERNA), address: 'ul. Testova 1, 1000 Sofia, Bulgaria' },
      currency: 'EUR',
      lines: [
        { description: 'Software subscription, November 2026', unit: 'pc.', quantity: 1, unitPriceCents: 18000, netCents: 18000, vatRateBp: 0, vatCents: 0 },
      ],
      netCents: 18000,
      vatCents: 0,
      grossCents: 18000,
      expectedFindings: [],
    },
  },
  {
    layout: 'invoice-bg',
    file: 'faktura-bez-dds-nomer.pdf',
    copy: false,
    payment: BANK_TRANSFER,
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: '0000000077',
      issueDate: '2026-11-25',
      supplier: USLUGI,
      buyer: asBuyer(PRIMERNA),
      currency: 'EUR',
      lines: [
        { description: 'Консултантски услуги, ноември 2026', unit: 'бр.', quantity: 1, unitPriceCents: 20000, netCents: 20000, vatRateBp: 2000, vatCents: 4000 },
      ],
      netCents: 20000,
      vatCents: 4000,
      grossCents: 24000,
      expectedFindings: ['doc.missing-vat-number'],
    },
  },
  {
    // The printed totals lead. VAT per line on the gross prices gives 4,66; computed from the total it
    // would be 4,65.
    layout: 'receipt',
    file: 'kasov-bon.png',
    time: '14:32:07',
    grossLines: [
      { unitCents: 1299, totalCents: 1299 },
      { unitCents: 498, totalCents: 1494 },
    ],
    values: {
      readable: true,
      kind: 'receipt',
      direction: 'expense',
      number: '0000815',
      issueDate: '2026-11-28',
      supplier: MAGAZIN,
      buyer: { name: '', eik: '', vatNumber: '', address: '' },
      currency: 'EUR',
      lines: [
        { description: 'Химикалки, комплект', unit: 'бр.', quantity: 1, unitPriceCents: 1082, netCents: 1082, vatRateBp: 2000, vatCents: 217 },
        { description: 'Почистващ препарат', unit: 'бр.', quantity: 3, unitPriceCents: 415, netCents: 1245, vatRateBp: 2000, vatCents: 249 },
      ],
      netCents: 2327,
      vatCents: 466,
      grossCents: 2793,
      expectedFindings: [],
    },
  },
  {
    // An invoice the company issued in its old software; its number is already issued in the sequence (S-63).
    layout: 'invoice-bg',
    file: 'izhodyashta-stara.pdf',
    copy: false,
    payment: BANK_TRANSFER,
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'sale',
      number: '0000000160',
      issueDate: '2026-11-27',
      supplier: PRIMERNA,
      buyer: KLIENT,
      currency: 'EUR',
      lines: [
        { description: 'Счетоводни услуги, ноември 2026', unit: 'бр.', quantity: 1, unitPriceCents: 100000, netCents: 100000, vatRateBp: 2000, vatCents: 20000 },
      ],
      netCents: 100000,
      vatCents: 20000,
      grossCents: 120000,
      expectedFindings: [],
    },
  },
  { layout: 'blank', file: 'nechetim.pdf' },
  {
    // Two rates in one invoice: the nights at 9% and the dinner at 20%, with the sums by rate printed.
    layout: 'invoice-bg',
    file: 'faktura-hotel.pdf',
    copy: false,
    payment: 'с карта',
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: '0000004518',
      issueDate: '2026-11-12',
      supplier: HOTEL,
      buyer: asBuyer(PRIMERNA),
      currency: 'EUR',
      lines: [
        { description: 'Нощувка', unit: 'бр.', quantity: 2, unitPriceCents: 9000, netCents: 18000, vatRateBp: 900, vatCents: 1620 },
        { description: 'Вечеря', unit: 'бр.', quantity: 1, unitPriceCents: 3500, netCents: 3500, vatRateBp: 2000, vatCents: 700 },
      ],
      netCents: 21500,
      vatCents: 2320,
      grossCents: 23820,
      expectedFindings: [],
    },
  },
  {
    // An invoice in US dollars from a supplier outside the EU: reverse charge.
    layout: 'invoice-en',
    file: 'faktura-usd.pdf',
    copy: false,
    payment: 'Card',
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: 'CT-2026-00417',
      issueDate: '2026-11-30',
      supplier: CLOUD,
      buyer: { ...asBuyer(PRIMERNA), address: 'ul. Testova 1, 1000 Sofia, Bulgaria' },
      currency: 'USD',
      lines: [
        { description: 'Cloud hosting, November 2026', unit: 'pc.', quantity: 1, unitPriceCents: 24000, netCents: 24000, vatRateBp: 0, vatCents: 0 },
      ],
      netCents: 24000,
      vatCents: 0,
      grossCents: 24000,
      expectedFindings: [],
    },
  },
  {
    // A photo of an invoice with a smudge over the ninth digit of its number: 0000002318 reads as 00000023?8.
    layout: 'photo',
    file: 'faktura-razmazan-nomer.png',
    payment: 'в брой',
    smudgedDigit: 8,
    values: {
      readable: true,
      kind: 'invoice',
      direction: 'expense',
      number: '0000002318',
      issueDate: '2026-11-26',
      supplier: RESTORANT,
      buyer: asBuyer(PRIMERNA),
      currency: 'EUR',
      lines: [
        { description: 'Обяд, служебна среща', unit: 'бр.', quantity: 1, unitPriceCents: 5000, netCents: 5000, vatRateBp: 2000, vatCents: 1000 },
      ],
      netCents: 5000,
      vatCents: 1000,
      grossCents: 6000,
      expectedFindings: [],
      smudged: ['number'],
    },
  },
  {
    // Two invoices of two suppliers scanned into one file, a page each.
    layout: 'invoices-bg',
    file: 'dva-dokumenta.pdf',
    title: 'Сканирани документи',
    documents: [
      {
        copy: false,
        payment: BANK_TRANSFER,
        values: {
          readable: true,
          kind: 'invoice',
          direction: 'expense',
          number: '0000000345',
          issueDate: '2026-11-19',
          supplier: OFIS,
          buyer: asBuyer(PRIMERNA),
          currency: 'EUR',
          lines: [
            { description: 'Хартия А4, кашон', unit: 'бр.', quantity: 2, unitPriceCents: 2500, netCents: 5000, vatRateBp: 2000, vatCents: 1000 },
          ],
          netCents: 5000,
          vatCents: 1000,
          grossCents: 6000,
          expectedFindings: [],
        },
      },
      {
        copy: false,
        payment: BANK_TRANSFER,
        values: {
          readable: true,
          kind: 'invoice',
          direction: 'expense',
          number: '0000061207',
          issueDate: '2026-11-23',
          supplier: KURIER,
          buyer: asBuyer(PRIMERNA),
          currency: 'EUR',
          lines: [
            { description: 'Куриерски услуги, ноември 2026', unit: 'бр.', quantity: 1, unitPriceCents: 4000, netCents: 4000, vatRateBp: 2000, vatCents: 800 },
          ],
          netCents: 4000,
          vatCents: 800,
          grossCents: 4800,
          expectedFindings: [],
        },
      },
    ],
  },
];
