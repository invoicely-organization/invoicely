// The documents of „Фючър Екс ЕООД“, the company of the seed (tools/staging/seed.mjs): the world of the prototype of
// „Разход от сканирана фактура“. They name it as the recipient, so its expenses can be confirmed: the fourteen samples
// name „Примерна Фирма ЕООД“, and an expense whose document names another company is only rejected. The seed uploads
// these files and takes the values of its expenses from their samples.json; the scanner of local work knows them too.
// The suppliers are made up, with ЕИК of the range of the samples (a valid check digit, no real company).
import { type InvoiceSample, type PhotoSample, bgAddress } from './data.ts';

type Supplier = InvoiceSample['values']['supplier'];
type Buyer = InvoiceSample['values']['buyer'];
type Line = InvoiceSample['values']['lines'][number];

const FUTUREX: Buyer = { name: 'Фючър Екс ЕООД', eik: '206123451', vatNumber: 'BG206123451', address: 'гр. София, ул. „Шипка“ 12' };
const FUTUREX_EN: Buyer = { ...FUTUREX, address: 'ul. Shipka 12, 1504 Sofia, Bulgaria' };
// The other company of the same person in the seed: a document that names it is not an expense of „Фючър Екс“.
const DIMI: Buyer = { name: 'Дими Консулт ООД', eik: '205987658', vatNumber: '', address: 'гр. Пловдив, ул. „Иван Вазов“ 5' };

const bg = (name: string, eik: string, city: string, street: string, streetNumber: string): Supplier => ({ name, eik, vatNumber: `BG${eik}`, country: 'BG', ...bgAddress(city, street, streetNumber) });
const POD_LIPITE = bg('Под липите ЕООД', '999000501', 'София', 'ул. „Цар Асен“', '12');
const HOTEL_RILA = bg('Хотел Рила АД', '999000519', 'Банско', 'ул. „Пирин“', '96');
const PETROL = bg('Петрол Трейд ООД', '999000526', 'Пловдив', 'бул. „Марица“', '154');
const OFFICE = bg('Офис Маркет ООД', '999000533', 'София', 'бул. „България“', '81');
const VIVATEL = bg('Вивател ЕАД', '999000540', 'София', 'бул. „Цариградско шосе“', '115');
const CLOUDBASE: Supplier = { name: 'Cloudbase Inc.', eik: '', vatNumber: '', country: 'US', address: '548 Market St, San Francisco, USA', street: 'Market St', streetNumber: '548', city: 'San Francisco', postalCode: '', region: '' };

// A line: the quantity, the price of one in cents and the rate; its base and its VAT are given, never worked out here.
const line = (description: string, unit: string, quantity: number, unitPriceCents: number, netCents: number, vatRateBp: number, vatCents: number): Line => ({ description, unit, quantity, unitPriceCents, netCents, vatRateBp, vatCents });

function values(supplier: Supplier, buyer: Buyer, number: string, issueDate: string, lines: Line[], sums: { netCents: number; vatCents: number; grossCents: number }, currency: 'EUR' | 'USD' = 'EUR'): InvoiceSample['values'] {
  return { readable: true, kind: 'invoice', direction: 'expense', number, issueDate, supplier, buyer, currency, lines, ...sums, expectedFindings: [] };
}

const cloudbase = (file: string, number: string, issueDate: string, month: string): InvoiceSample => ({
  layout: 'invoice-en',
  file,
  copy: false,
  payment: 'Card',
  // 200,00 + 40,00 = 240,00 USD, no VAT charged: reverse charge.
  values: values(CLOUDBASE, FUTUREX_EN, number, issueDate, [line(`Cloud hosting, ${month} 2026`, 'pc.', 1, 20000, 20000, 0, 0), line('Additional storage 500 GB', 'pc.', 1, 4000, 4000, 0, 0)], { netCents: 24000, vatCents: 0, grossCents: 24000 }, 'USD'),
});

export const FUTUREX_SAMPLES: (InvoiceSample | PhotoSample)[] = [
  {
    // A photo with a smudge over the ninth digit of its number: 0000004812 reads as 00000048?2.
    layout: 'photo',
    file: 'IMG_4812.png',
    payment: 'с карта',
    smudgedDigit: 8,
    // 56,00 + 7,00 + 9,00 = 72,00; 20 % is 14,40; 86,40.
    values: {
      ...values(POD_LIPITE, FUTUREX, '0000004812', '2026-12-15', [line('Обедно меню', 'бр.', 4, 1400, 5600, 2000, 1120), line('Минерална вода 0,75 л', 'бр.', 2, 350, 700, 2000, 140), line('Кафе еспресо', 'бр.', 4, 225, 900, 2000, 180)], { netCents: 7200, vatCents: 1440, grossCents: 8640 }),
      smudged: ['number'],
    },
  },
  {
    // Two rates: the nights at 9 % (180,00 + 16,20) and the rest at 20 % (35,00 + 7,00); 238,20.
    layout: 'invoice-bg',
    file: 'Hotel-Rila-2291.pdf',
    copy: false,
    payment: 'по банков път',
    values: values(HOTEL_RILA, FUTUREX, '0000022910', '2026-12-11', [line('Нощувка, двойна стая', 'бр.', 2, 9000, 18000, 900, 1620), line('Паркинг', 'бр.', 2, 1000, 2000, 2000, 400), line('Минибар', 'бр.', 1, 1500, 1500, 2000, 300)], { netCents: 21500, vatCents: 2320, grossCents: 23820 }),
  },
  cloudbase('Cloudbase-INV-2026-1187.pdf', 'INV-2026-1187', '2026-12-01', 'December'),
  cloudbase('Cloudbase-INV-2026-1043.pdf', 'INV-2026-1043', '2026-11-02', 'November'),
  {
    // A photo with a smudge over the ninth digit of its number. 40,8 л at 1,25 = 51,00; 20 % is 10,20; 61,20.
    layout: 'photo',
    file: 'IMG_4830.png',
    payment: 'с карта',
    smudgedDigit: 8,
    values: { ...values(PETROL, FUTUREX, '1000345611', '2026-12-16', [line('Дизел', 'л', 40.8, 125, 5100, 2000, 1020)], { netCents: 5100, vatCents: 1020, grossCents: 6120 }), smudged: ['number'] },
  },
  {
    // The recipient is another company. 24,00 + 16,00 = 40,00; 20 % is 8,00; 48,00.
    layout: 'invoice-bg',
    file: 'Office-Market-0000910034.pdf',
    copy: false,
    payment: 'в брой',
    values: values(OFFICE, DIMI, '0000910034', '2026-12-09', [line('Хартия A4, 5 пакета', 'бр.', 2, 1200, 2400, 2000, 480), line('Тонер касета', 'бр.', 1, 1600, 1600, 2000, 320)], { netCents: 4000, vatCents: 800, grossCents: 4800 }),
  },
  {
    // 25,00 + 4,00 = 29,00; 20 % is 5,80; 34,80.
    layout: 'invoice-bg',
    file: 'Vivatel-12-2026.pdf',
    copy: false,
    payment: 'по банков път',
    values: values(VIVATEL, FUTUREX, '7004518822', '2026-12-14', [line('Месечна такса, ноември 2026', 'бр.', 1, 2500, 2500, 2000, 500), line('Разговори извън пакета', 'бр.', 1, 400, 400, 2000, 80)], { netCents: 2900, vatCents: 580, grossCents: 3480 }),
  },
  {
    // 25,00 + 6,50 = 31,50; 20 % is 6,30; 37,80.
    layout: 'invoice-bg',
    file: 'Vivatel-11-2026.pdf',
    copy: false,
    payment: 'по банков път',
    values: values(VIVATEL, FUTUREX, '7004401377', '2026-11-13', [line('Месечна такса, октомври 2026', 'бр.', 1, 2500, 2500, 2000, 500), line('Разговори извън пакета', 'бр.', 1, 650, 650, 2000, 130)], { netCents: 3150, vatCents: 630, grossCents: 3780 }),
  },
];
