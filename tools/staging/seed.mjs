// The seed of staging: the world of the prototypes of „Вход, фирми и достъп“ (spec INV-246) and of „Фактура за
// продажба“ (spec INV-252), so every scenario of the two sectors can be tried. Run after a deploy with
// `pnpm seed:staging`; running it again changes nothing.
//
//   Йоан: his workspace with „Фючър Екс ЕООД“ and „Дими Консулт ООД“; Мария is in it with all companies.
//   Мария: her workspace „Счетоводна кантора Петрова“ with six companies; Елена is in it with all companies and Петър
//     with „Петров Строй ЕООД“ only.
//   Елена, Петър, Георги: each also has his own workspace, empty.
//   Георги: a pending invitation from Мария for „Ален Мак АД“.
//   Ива: a confirmed account and nothing else; her first login makes her own empty workspace (the first company).
//   „Фючър Екс ЕООД“: registered for VAT, with a bank account, counterparties, products and the sales documents of the
//     prototype (invoice-store.ts) that the product can make today: the proformas 0000000020 and 0000000021, the
//     invoices 0000000101 (by the proforma 0000000020) to 0000000110 without 0000000108, which is a gap, some paid,
//     some unpaid, some overdue, 0000000106 void, the credit note 0000000111 to 0000000101, and a draft. „Дими Консулт
//     ООД“ stays empty. 0000000104 and the draft are in dollars. What differs from the prototype, until the product can
//     do it: a paid document is paid on the day of the seed, because „Платена“ is always today.
//
// It goes through the product, as the people would: a login to Supabase Auth, GET /api/v1/me (the first one creates the
// user and his own workspace), the companies, the invitations, and each invitation accepted with the login of the
// invited person. Only an account that is missing, or cannot log in with the password, goes through the admin API of
// Supabase Auth: it is created (or fixed) confirmed, because „Confirm email“ is on in the staging project. So the seed
// needs no database password, and the secret key only when an account has to be made.
//
// What it reads, from the environment, else from ~/.invoicely/staging-test.env:
//   STAGING_SUPABASE_URL, STAGING_SUPABASE_PUBLISHABLE_KEY: the Auth of the project (Project Settings → API Keys).
//   STAGING_TEST_PASSWORD: the password of every person of the seed.
//   STAGING_SUPABASE_SECRET_KEY: the secret key, only when an account has to be created or fixed.
//   STAGING_API_URL: the api; else the api of README "Staging".
// Without the first three it says what is missing and ends with 0. The password and the keys never reach the output.
// Pointed at a local stack: STAGING_SUPABASE_URL=http://127.0.0.1:54321, STAGING_API_URL=http://localhost:3000 and the
// keys of `supabase status`.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const say = (line) => process.stdout.write(`${line}\n`);

// The people of the prototype (prototype-store.ts), on the reserved domain .test, so no mail reaches anyone.
const PEOPLE = {
  yoan: { fullName: 'Йоан Димитров', email: 'yoan@futurex.test' },
  maria: { fullName: 'Мария Петрова', email: 'maria@petrova-acc.test' },
  elena: { fullName: 'Елена Колева', email: 'elena@petrova-acc.test' },
  petar: { fullName: 'Петър Иванов', email: 'petar@petrovstroy.test' },
  georgi: { fullName: 'Георги Стоянов', email: 'georgi@alenmak.test' },
  iva: { fullName: 'Ива Николова', email: 'iva@nikolova.test' },
};
const MARIAS_WORKSPACE = 'Счетоводна кантора Петрова';
// The companies of the prototype, with made-up ЕИК with a valid check digit.
const company = (name, eik, city) => ({ name, eik, city, country: 'BG', startDate: '2026-09-01' });
const YOANS_COMPANIES = [
  company('Фючър Екс ЕООД', '206123451', 'София'),
  company('Дими Консулт ООД', '205987658', 'Пловдив'),
];
const MARIAS_COMPANIES = [
  company('Бяла Роза ЕООД', '131234568', 'Казанлък'),
  company('Транс Карго ООД', '102345672', 'Бургас'),
  company('Пекарна Славейков ЕТ', '040567898', 'София'),
  company('Петров Строй ЕООД', '203456790', 'Варна'),
  company('Ален Мак АД', '121987650', 'София'),
  company('Медика Плюс ООД', '204111224', 'Русе'),
];
// „Фючър Екс“ as an invoice needs it (ЗДДС чл. 114): its address and its VAT registration.
const FUTUREX = 'Фючър Екс ЕООД';
const FUTUREX_DATA = { vatNumber: 'BG206123451', vatRegisteredFrom: '2026-09-01', street: 'ул. Шипка', streetNo: '12', city: 'София', postalCode: '1504' };
const FUTUREX_ACCOUNT = { iban: 'BG80BNBG96611020345678', bankName: 'Банка ДСК', currency: 'EUR' };
// Its counterparties: one of each kind, with made-up identifiers (the ЕИК with a valid check digit).
const COUNTERPARTIES = {
  alfa: { type: 'bg_company', name: 'Алфа Софт ООД', eik: '201234563', vatNumber: 'BG201234563', street: 'бул. Витоша', streetNumber: '45', city: 'София', postalCode: '1000' },
  pekarna: { type: 'bg_company', name: 'Пекарна Славейков ЕТ', eik: '040567898', street: 'пл. Славейков', streetNumber: '3', city: 'София', postalCode: '1000' },
  nordwind: { type: 'eu_company', name: 'Nordwind Logistik GmbH', country: 'DE', vatNumber: 'DE811234567', street: 'Speicherstadt', streetNumber: '7', city: 'Hamburg', postalCode: '20457' },
  acme: { type: 'non_eu_company', name: 'Acme Corp.', country: 'US', street: '500 Congress Ave', city: 'Austin, TX', postalCode: '78701' },
  ivan: { type: 'person', name: 'Иван Георгиев', street: 'ул. Капитан Райчо', streetNumber: '8', city: 'Пловдив', postalCode: '4000' },
};
const PRODUCTS = {
  dev: { code: 'DEV', name: 'Разработка на софтуер', kind: 'service', unitCode: 'HUR' },
  support: { code: 'SUPPORT', name: 'Абонаментна поддръжка', kind: 'service', unitCode: 'MON' },
  hosting: { code: 'HOSTING', name: 'Хостинг', kind: 'service', unitCode: 'MON' },
  licence: { code: 'LICENCE', name: 'Лиценз Invoicely Pro', kind: 'service', unitCode: 'H87' },
  old: { code: 'OLD', name: 'Консултация (стара цена)', kind: 'service', unitCode: 'HUR', isActive: false },
};
// The VAT treatments of the lines, by the code of the reference list.
const VAT = { s20: 'sale_standard_20', reverse: 'sale_eu_services', outside: 'sale_non_eu_services', icd: 'sale_icd_goods' };
const line = (description, unitCode, quantity, unitPrice, vat = 's20', product = null) => ({ description, unitCode, quantity, unitPrice, vat, product });
// The sales documents: the proformas, then the invoices and the notes in the order of their numbers: an issued number
// has the date of its neighbours around it (ADR-0001), so they are issued in this order, and a document comes after
// the one it is made from. `kind` is an invoice when not said. `due` in days after the date of issue; null for none.
// `payment` is how it is paid (by bank when not said), `order` the number of the order of the client, `currency` the
// currency of the document (the euro when not said): the seed writes no rate of exchange, the api loads the rates of the
// ECB itself (the job fx.rates at the first login of the day, and a document in another currency waits for that load),
// so the invoice in dollars takes the real rate the ECB published for its date. `by` is the
// number of the proforma an invoice is made by („Фактура по нея“), `of` the number of the invoice of a note with its
// `reason`, `voided` the reason an issued document is made void with.
const DOCUMENTS = [
  { kind: 'proforma', number: 20, to: 'alfa', date: '2026-11-01', due: null, paid: true, lines: [line('Абонаментна поддръжка, ноември', 'MON', '1', '450', 's20', 'support')] },
  {
    kind: 'proforma',
    number: 21,
    to: 'pekarna',
    date: '2026-12-11',
    due: 7,
    note: 'Авансово плащане 50 %.',
    lines: [line('Нов модул за доставки', 'H87', '1', '2400'), line('Обучение на персонала', 'HUR', '4', '40', 's20', 'dev')],
  },
  { number: 101, to: 'alfa', date: '2026-11-03', paid: true, by: 20, lines: [line('Абонаментна поддръжка, ноември', 'MON', '1', '450', 's20', 'support')] },
  { number: 102, to: 'pekarna', date: '2026-11-05', paid: true, lines: [line('Сайт и онлайн поръчки', 'H87', '1', '1200'), line('Хостинг', 'MON', '12', '15', 's20', 'hosting')] },
  { number: 103, to: 'nordwind', date: '2026-11-12', paid: true, lines: [line('Software development', 'HUR', '64', '55', 'reverse', 'dev')] },
  { number: 104, to: 'acme', date: '2026-11-18', paid: true, order: 'PO-4471', currency: 'USD', lines: [line('Integration work, November', 'HUR', '40', '70', 'outside', 'dev')] },
  // Three lines of 3 × 0,33 € at 20 %: a base of 2,97 € and a VAT of 0,59 € (ADR-0006). Overdue since 09.12.2026.
  {
    number: 105,
    to: 'alfa',
    date: '2026-11-25',
    lines: [
      line('Лиценз Invoicely Pro', 'H87', '3', '0.33', 's20', 'licence'),
      line('Лиценз Invoicely Pro, допълнителен', 'H87', '3', '0.33', 's20', 'licence'),
      line('Лиценз Invoicely Pro, тестов', 'H87', '3', '0.33', 's20', 'licence'),
    ],
  },
  { number: 106, to: 'pekarna', date: '2026-11-27', voided: 'Грешен контрагент', lines: [line('Поправка на сайта', 'HUR', '3', '40', 's20', 'dev')] },
  // Overdue since 08.12.2026.
  { number: 107, to: 'alfa', date: '2026-12-01', due: 7, lines: [line('Абонаментна поддръжка, декември', 'MON', '1', '450', 's20', 'support'), line('Разработка на софтуер', 'HUR', '12', '45', 's20', 'dev')] },
  // 0000000108 is a gap: the number was skipped in the old software.
  { number: 109, to: 'nordwind', date: '2026-12-04', lines: [line('Server hardware (resale)', 'H87', '2', '1890', 'icd')] },
  { number: 110, to: 'ivan', date: '2026-12-09', due: null, paid: true, payment: 'cash', lines: [line('Ремонт на лаптоп', 'H87', '1', '85')] },
  {
    kind: 'credit_note',
    number: 111,
    to: 'alfa',
    date: '2026-12-10',
    of: 101,
    reason: 'Отстъпка за прекъсване на услугата',
    lines: [line('Абонаментна поддръжка, ноември (отстъпка)', 'MON', '1', '50', 's20', 'support')],
  },
];
const DRAFT = { to: 'acme', currency: 'USD', lines: [line('Integration work, December', 'HUR', '24', '70', 'outside', 'dev')] };
const STAGING_API_DEFAULT = 'https://invoicely-api-maco.onrender.com';
const WAKE_MS = 3 * 60_000;

function readAccountFile() {
  const file = join(homedir(), '.invoicely', 'staging-test.env');
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?(STAGING_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

async function json(res, what) {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return text === '' ? null : JSON.parse(text);
}

// The free plan of Render sleeps: the first request may wait about a minute (README "Staging").
async function wake(apiUrl) {
  const deadline = Date.now() + WAKE_MS;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${apiUrl}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await sleep(3000);
  }
  throw new Error(`the api did not answer GET /health in ${WAKE_MS / 60_000} minutes`);
}

// Supabase Auth: the login of a person, and the admin API for an account that cannot log in.
function auth({ supabaseUrl, publishableKey, secretKey, password }) {
  async function login(person) {
    const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email: person.email, password }),
    });
    if (res.status === 400) return null;
    return (await json(res, `the login of ${person.email}`)).access_token;
  }

  async function admin(method, path, body) {
    if (!secretKey) throw new Error('an account has to be created or fixed: STAGING_SUPABASE_SECRET_KEY is missing');
    const res = await fetch(`${supabaseUrl}/auth/v1/admin${path}`, {
      method,
      headers: { apikey: secretKey, authorization: `Bearer ${secretKey}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return json(res, `${method} /auth/v1/admin${path}`);
  }

  async function findAccount(email) {
    for (let page = 1; ; page += 1) {
      const { users } = await admin('GET', `/users?page=${page}&per_page=1000`);
      const found = users.find((u) => u.email?.toLowerCase() === email);
      if (found || users.length < 1000) return found;
    }
  }

  // A confirmed account with the password and the name of the person, then his login.
  return async function sessionOf(person) {
    const token = await login(person);
    if (token) return token;
    const account = { password, email_confirm: true, user_metadata: { full_name: person.fullName } };
    const existing = await findAccount(person.email);
    if (existing) {
      await admin('PUT', `/users/${existing.id}`, account);
      say(`Акаунтът на ${person.fullName} е потвърден с паролата на seed-а.`);
    } else {
      await admin('POST', '/users', { email: person.email, ...account });
      say(`Акаунтът на ${person.fullName} е създаден.`);
    }
    const again = await login(person);
    if (!again) throw new Error(`${person.email} cannot log in after the admin API`);
    return again;
  };
}

function api(apiUrl, token) {
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const call = async (method, path, body, extra = {}) =>
    json(
      await fetch(`${apiUrl}/api/v1${path}`, {
        method,
        headers: { ...headers, ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      `${method} ${path}`,
    );
  return {
    get: (path) => call('GET', path),
    patch: (path, body) => call('PATCH', path, body),
    put: (path, body) => call('PUT', path, body),
    delete: (path) => call('DELETE', path),
    post: (path, body, key = randomUUID()) => call('POST', path, body, { 'Idempotency-Key': key }),
  };
}

async function ownWorkspace(person) {
  const me = await person.api.get('/me');
  const ws = me.workspaces.find((w) => w.own);
  if (!ws) throw new Error(`GET /me of ${person.email} gave no own workspace`);
  return ws;
}

async function rename(person, ws, name) {
  if (ws.name === name) return;
  const { version } = await person.api.get(`/workspaces/${ws.id}`);
  await person.api.patch(`/workspaces/${ws.id}`, { name, version });
  say(`Пространството на ${person.fullName} е „${name}“.`);
}

// The companies of the workspace, by ЕИК; a company already there stays as it is. Returns their ids by name.
async function ensureCompanies(manager, wsId, companies) {
  const path = `/workspaces/${wsId}/companies`;
  const { items } = await manager.api.get(path);
  const byEik = new Map(items.map((c) => [c.eik, c.id]));
  const ids = new Map();
  for (const c of companies) {
    let id = byEik.get(c.eik);
    if (!id) {
      ({ id } = await manager.api.post(path, c, `seed-staging-${wsId}-${c.eik}`));
      say(`„${c.name}“ е добавена.`);
    }
    ids.set(c.name, id);
  }
  return ids;
}

const sameScope = (invitation, companyIds) =>
  companyIds === 'all'
    ? invitation.allCompanies
    : !invitation.allCompanies && [...invitation.companyIds].sort().join() === [...companyIds].sort().join();

// The person in the workspace with the companies (`'all'` or ids), through an invitation of the manager accepted by the
// person. A member already there stays as he is. An open invitation of an earlier run is cancelled first: its link was
// shown once and is gone.
async function ensureMember(manager, wsId, person, companyIds) {
  const { items: members } = await manager.api.get(`/workspaces/${wsId}/members`);
  if (members.some((m) => m.email.toLowerCase() === person.email)) return;
  await cancelOpen(manager, wsId, person);
  const link = await invite(manager, wsId, person, companyIds);
  const token = link.split('/invitations/')[1];
  await person.api.post(`/invitations/${token}/accept`, {});
  say(`${person.fullName} прие поканата на ${manager.fullName}.`);
}

async function cancelOpen(manager, wsId, person, keep = () => false) {
  const { items } = await manager.api.get(`/workspaces/${wsId}/invitations`);
  let kept = false;
  for (const i of items.filter((x) => x.email.toLowerCase() === person.email)) {
    if (!kept && keep(i)) kept = true;
    else await manager.api.delete(`/workspaces/${wsId}/invitations/${i.id}`);
  }
  return kept;
}

async function invite(manager, wsId, person, companyIds) {
  const all = companyIds === 'all';
  const created = await manager.api.post(`/workspaces/${wsId}/invitations`, {
    email: person.email,
    allCompanies: all,
    companyIds: all ? [] : companyIds,
  });
  return created.link;
}

const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const sofiaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date());
const numberOf = (n) => String(n).padStart(10, '0');

// The records of a list of the company that the seed needs, by its own keys: one already there (the same `field`)
// stays as it is, a missing one is added.
async function ensureRecords(person, path, wanted, field) {
  const have = new Map();
  for (let cursor; ; ) {
    const page = await person.api.get(cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path);
    for (const item of page.items) have.set(item[field], item.id);
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  const ids = {};
  for (const [key, record] of Object.entries(wanted)) {
    ids[key] = have.get(record[field]) ?? (await person.api.post(path, record)).id;
  }
  return ids;
}

// The sales documents of „Фючър Екс“, through the product as a person would make them: the data of the company, a bank
// account, the counterparties, the products, then each document as a draft with its number („Фактура“, „Проформа“,
// „Фактура по нея“ of its proforma, „КИ“ of its invoice), „Издай“, „Платена“ and „Анулирай“. A run after a failed one
// goes on from where it stopped: what is there is read from the register first.
async function ensureSales(person, companyId) {
  const base = `/companies/${companyId}`;
  const company = await person.api.get(base);
  if (!company.vatNumber) await person.api.patch(base, { ...FUTUREX_DATA, version: company.version });

  const accounts = await person.api.get(`${base}/bank-accounts`);
  const bankAccountId =
    accounts.items.find((a) => a.iban === FUTUREX_ACCOUNT.iban)?.id ?? (await person.api.post(`${base}/bank-accounts`, FUTUREX_ACCOUNT)).id;
  const counterparties = await ensureRecords(person, `${base}/counterparties`, COUNTERPARTIES, 'name');
  const products = await ensureRecords(person, `${base}/products`, PRODUCTS, 'code');

  const today = sofiaToday();
  const treatmentsOn = new Map();
  async function treatmentId(code, date) {
    if (!treatmentsOn.has(date)) {
      const { items } = await person.api.get(`${base}/vat-treatments?documentKind=invoice&date=${date}`);
      treatmentsOn.set(date, new Map(items.map((t) => [t.code, t.id])));
    }
    const id = treatmentsOn.get(date).get(VAT[code]);
    if (!id) throw new Error(`no VAT treatment ${VAT[code]} on ${date}`);
    return id;
  }
  async function bodyOf(invoice, date, number) {
    const lines = [];
    for (const l of invoice.lines) {
      lines.push({
        productId: l.product === null ? null : products[l.product],
        description: l.description,
        unitCode: l.unitCode,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        vatTreatmentId: await treatmentId(l.vat, date),
        // A line typed by hand becomes a product at „Издай“, as the box of the panel has it.
        saveAsProduct: true,
      });
    }
    const due = invoice.due === undefined ? 14 : invoice.due;
    return {
      counterpartyId: counterparties[invoice.to],
      issueDate: date,
      taxEventDate: date,
      dueDate: due === null ? null : addDays(date, due),
      currency: invoice.currency ?? 'EUR',
      paymentMethod: invoice.payment ?? 'bank_transfer',
      orderReference: invoice.order ?? null,
      bankAccountId,
      note: invoice.note ?? null,
      reason: invoice.reason ?? null,
      lines,
      number,
      // A number that fills a gap is taken at once: the seed is the person who saw the warning.
      fillGap: true,
    };
  }
  // The proformas and the invoices have each their own numbers (ADR-0001): a document of the register by its sequence
  // and its number.
  const keyOf = (kind, number) => `${kind === 'proforma' ? 'proforma' : 'invoice'} ${number}`;
  // A draft as the panel makes it: „Фактура“ or „Проформа“ gives it the next number and today's date, „Фактура по нея“
  // and „КИ“ make it from the document it is tied to; then it is filled in. A draft that cannot be filled in is
  // deleted, so a failed run leaves no empty draft holding a number.
  async function draftOf(invoice, date, number) {
    const kind = invoice.kind ?? 'invoice';
    const from = (sourceKind, sourceNumber) => {
      const source = rows.get(keyOf(sourceKind, numberOf(sourceNumber)));
      if (!source) throw new Error(`the seed has no ${sourceKind} ${sourceNumber} to make ${kind} ${number} from`);
      return `${base}/sales-documents/${source.id}`;
    };
    let draft;
    if (invoice.by !== undefined) draft = await person.api.post(`${from('proforma', invoice.by)}/invoice`);
    else if (invoice.of !== undefined) draft = await person.api.post(`${from('invoice', invoice.of)}/notes`, { kind });
    else draft = await person.api.post(`${base}/sales-documents`, { kind });
    try {
      const filled = await person.api.patch(`${base}/sales-documents/${draft.id}`, { ...(await bodyOf(invoice, date, number)), version: draft.version });
      // A document in another currency has its sums in euro once the api has the rate of the ECB for its date.
      if (filled.currency !== 'EUR' && filled.euro === null) {
        throw new Error(`няма курс на ЕЦБ за ${filled.currency} към ${date}: ${filled.problems.map((p) => p.text).join(' ')}`);
      }
      return filled;
    } catch (error) {
      await person.api.delete(`${base}/sales-documents/${draft.id}`);
      throw error;
    }
  }

  // The register as it is now, by number: a document of an earlier run is not made again.
  const rows = new Map();
  for (let cursor; ; ) {
    const page = await person.api.get(cursor ? `${base}/sales-documents?cursor=${encodeURIComponent(cursor)}` : `${base}/sales-documents`);
    for (const row of page.items) if (row.type === 'document') rows.set(keyOf(row.kind, row.number), row);
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  let made = 0;
  for (const invoice of DOCUMENTS) {
    const kind = invoice.kind ?? 'invoice';
    const number = numberOf(invoice.number);
    const key = keyOf(kind, number);
    let row = rows.get(key);
    // The draft of an earlier run took the next number, which a document of the seed carries now: it gives it back, and
    // a new draft is made at the end.
    if (row && row.state === 'draft' && row.kind !== kind) {
      await person.api.delete(`${base}/sales-documents/${row.id}`);
      rows.delete(key);
      row = undefined;
    }
    if (!row) {
      row = await draftOf(invoice, invoice.date, number);
      made += 1;
    }
    if (row.state === 'draft') {
      const { version } = await person.api.get(`${base}/sales-documents/${row.id}`);
      row = await person.api.post(`${base}/sales-documents/${row.id}/issue`, { version });
    }
    if (invoice.paid && row.state !== 'paid') row = await person.api.put(`${base}/sales-documents/${row.id}/payment`, { paid: true });
    if (invoice.voided !== undefined && row.state !== 'voided') row = await person.api.post(`${base}/sales-documents/${row.id}/void`, { reason: invoice.voided });
    rows.set(key, row);
  }
  // The draft takes the next number of the sequence; one draft of an earlier run is enough.
  if (![...rows.values()].some((row) => row.state === 'draft')) {
    await draftOf(DRAFT, today, null);
    made += 1;
  }
  say(made === 0 ? `Документите на „${FUTUREX}“ са на мястото си.` : `„${FUTUREX}“: нови документи за продажба: ${made}.`);
}

async function main() {
  const file = readAccountFile();
  const get = (name) => process.env[name]?.trim() || file[name];
  const need = ['STAGING_SUPABASE_URL', 'STAGING_SUPABASE_PUBLISHABLE_KEY', 'STAGING_TEST_PASSWORD'];
  const missing = need.filter((n) => !get(n));
  if (missing.length > 0) {
    say(`Seed-ът на staging е прескочен: липсват ${missing.join(', ')}.`);
    return 0;
  }
  const apiUrl = (get('STAGING_API_URL') ?? STAGING_API_DEFAULT).replace(/\/$/, '');
  const sessionOf = auth({
    supabaseUrl: get('STAGING_SUPABASE_URL').replace(/\/$/, ''),
    publishableKey: get('STAGING_SUPABASE_PUBLISHABLE_KEY'),
    secretKey: get('STAGING_SUPABASE_SECRET_KEY'),
    password: get('STAGING_TEST_PASSWORD'),
  });

  const people = {};
  for (const [key, person] of Object.entries(PEOPLE)) {
    people[key] = { ...person, api: api(apiUrl, await sessionOf(person)) };
  }
  const { yoan, maria, elena, petar, georgi } = people;
  await wake(apiUrl);

  // Ива stays without a request to the api: no user and no workspace until her first login.
  const yoansWs = await ownWorkspace(yoan);
  const mariasWs = await ownWorkspace(maria);
  for (const p of [elena, petar, georgi]) await ownWorkspace(p);

  await rename(maria, mariasWs, MARIAS_WORKSPACE);
  const yoans = await ensureCompanies(yoan, yoansWs.id, YOANS_COMPANIES);
  const marias = await ensureCompanies(maria, mariasWs.id, MARIAS_COMPANIES);

  await ensureMember(yoan, yoansWs.id, maria, 'all');
  await ensureMember(maria, mariasWs.id, elena, 'all');
  await ensureMember(maria, mariasWs.id, petar, [marias.get('Петров Строй ЕООД')]);

  // Георги: a pending invitation. A member already (he accepted it) or an open one for „Ален Мак АД“ stays.
  const alenMak = [marias.get('Ален Мак АД')];
  const { items: members } = await maria.api.get(`/workspaces/${mariasWs.id}/members`);
  if (members.some((m) => m.email.toLowerCase() === georgi.email)) {
    say(`${georgi.fullName} вече е приел поканата.`);
  } else if (await cancelOpen(maria, mariasWs.id, georgi, (i) => sameScope(i, alenMak))) {
    say(`Поканата за ${georgi.fullName} чака. Линкът се показа при създаването; нов: „Отмени“ в „Хора и достъп“ и пак seed.`);
  } else {
    const link = await invite(maria, mariasWs.id, georgi, alenMak);
    say(`Поканата за ${georgi.fullName} до „Ален Мак АД“ чака: ${link}`);
  }
  await ensureSales(yoan, yoans.get(FUTUREX));
  say('Светът на прототипа е на мястото си.');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    say(`Seed-ът на staging не мина: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
