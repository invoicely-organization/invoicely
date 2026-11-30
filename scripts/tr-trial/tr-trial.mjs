// INV-78: one-day trial of the Commercial Register (ТР) data. Not product code; nothing in apps/ or packages/ uses it.
//
// Run (one command, one or more EIKs given at run time; no real EIK is stored in the repo):
//   node scripts/tr-trial/tr-trial.mjs --data <file | folder | https-URL> [--data ...] <ЕИК> <ЕИК> ...
//
// --data is the Commercial Register open data (XML of the entries, data.egov.bg): a downloaded file, a folder of
// such files (read in name order, i.e. by day), or the https address of a file. More than one --data is allowed.
// Example with the invented sample: node scripts/tr-trial/tr-trial.mjs --data scripts/tr-trial/sample-response.xml 204567893
//
// For every EIK it prints the name, the address in parts, the managers, the registration date and the time in ms;
// "няма данни" or the error for an EIK it cannot read, then it goes on with the next (К8, К9). Before an https source
// it reads the site's robots.txt and does not fetch a path it disallows; a 403, 429 or CAPTCHA answer stops that
// source with the quote, never a workaround (К7).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { URL, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import process from 'node:process';

const { fetch, console, AbortSignal } = globalThis;

const USER_AGENT = 'invoicely-tr-trial/1 (INV-78, one-day trial)';
const TIMEOUT_MS = 20_000;

// ---------------------------------------------------------------- XML (no dependency: the trial adds none)

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, ref) => {
    if (ref.startsWith('#x')) return String.fromCodePoint(parseInt(ref.slice(2), 16));
    if (ref.startsWith('#')) return String.fromCodePoint(parseInt(ref.slice(1), 10));
    return ENTITIES[ref] ?? whole;
  });
}

function localName(name) {
  const colon = name.indexOf(':');
  return colon === -1 ? name : name.slice(colon + 1);
}

/** Parses XML into { name, attrs, children, text }. Throws on text that is not well-formed XML. */
export function parseXml(raw) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const token =
    /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|(<)/g;
  for (const m of raw.matchAll(token)) {
    const [, cdata, close, open, attrText, selfClose, text, stray] = m;
    const top = stack[stack.length - 1];
    if (stray !== undefined) throw new Error('отговорът не е валиден XML');
    if (cdata !== undefined) top.text += cdata;
    else if (text !== undefined) top.text += decode(text);
    else if (close !== undefined) {
      if (stack.length === 1 || top.name !== localName(close)) throw new Error('отговорът не е валиден XML');
      stack.pop();
    } else if (open !== undefined) {
      const attrs = {};
      for (const a of (attrText ?? '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attrs[localName(a[1])] = decode(a[2] ?? a[3] ?? '');
      }
      const node = { name: localName(open), attrs, children: [], text: '' };
      top.children.push(node);
      if (selfClose !== '/') stack.push(node);
    }
  }
  if (stack.length !== 1 || root.children.length === 0) throw new Error('отговорът не е валиден XML');
  return root;
}

function child(node, name) {
  return node?.children.find((c) => c.name === name);
}

function text(node) {
  return (node?.text ?? '').trim();
}

function descendants(node, name, out = []) {
  for (const c of node.children) {
    if (c.name === name) out.push(c);
    descendants(c, name, out);
  }
  return out;
}

// ---------------------------------------------------------------- the register's answer

/** All <Deed> elements (one company's entries each) of one open-data XML text. */
export function collectDeeds(raw) {
  return descendants(parseXml(raw), 'Deed');
}

/** The field elements of a deed (children of its <SubDeed>s that carry FieldIdent), oldest entry first. */
function fieldsOf(deeds) {
  const fields = [];
  for (const deed of deeds) {
    for (const sub of deed.children.filter((c) => c.name === 'SubDeed')) {
      for (const f of sub.children) if (f.attrs.FieldIdent !== undefined) fields.push({ deed, field: f });
    }
  }
  return fields.sort((a, b) => entryKey(a.field).localeCompare(entryKey(b.field)));
}

function entryKey(field) {
  return field.attrs.FieldEntryDate ?? field.attrs.FieldEntryNumber ?? '';
}

/** 'YYYY-MM-DD' from FieldEntryDate, or from an entry number, which starts with the day as YYYYMMDD. */
function entryDate(field) {
  const date = field.attrs.FieldEntryDate;
  if (date !== undefined && /^\d{4}-\d{2}-\d{2}/.test(date)) return date.slice(0, 10);
  const no = field.attrs.FieldEntryNumber ?? '';
  return /^\d{8}/.test(no) ? `${no.slice(0, 4)}-${no.slice(4, 6)}-${no.slice(6, 8)}` : null;
}

const ADDRESS_PARTS = {
  Country: 'country',
  District: 'district',
  Municipality: 'municipality',
  Settlement: 'settlement',
  Area: 'area',
  PostCode: 'postCode',
  HousingEstate: 'housingEstate',
  Street: 'street',
  StreetNumber: 'streetNumber',
  Block: 'block',
  Entrance: 'entrance',
  Floor: 'floor',
  Apartment: 'apartment',
};

function addressOf(seat) {
  const address = {};
  const node = child(seat, 'Address');
  for (const [tag, part] of Object.entries(ADDRESS_PARTS)) {
    const value = text(child(node, tag));
    if (value !== '') address[part] = value;
  }
  return address;
}

/**
 * The company from deeds of one EIK, read in entry order: the latest entry of a field wins and an "Erase" clears it.
 * Returns null when there is no deed.
 */
export function companyFromDeeds(deeds) {
  if (deeds.length === 0) return null;
  let companyName = deeds[0].attrs.CompanyName ?? '';
  let legalForm = deeds[0].attrs.LegalForm ?? '';
  let address = {};
  let managers = [];
  let registeredOn = null;
  for (const { deed, field } of fieldsOf(deeds)) {
    const erased = field.attrs.FieldOperation === 'Erase';
    const day = entryDate(field);
    if (day !== null && (registeredOn === null || day < registeredOn)) registeredOn = day;
    if (field.name === 'Company') companyName = erased ? '' : text(child(field, 'Text')) || text(field) || deed.attrs.CompanyName || '';
    if (field.name === 'LegalForm' && !erased) legalForm = text(child(field, 'LegalFormAbbr')) || legalForm;
    if (field.name === 'Seat') address = erased ? {} : addressOf(field);
    if (field.name === 'Managers') {
      const names = descendants(field, 'Name').map(text).filter((n) => n !== '');
      managers = erased ? managers.filter((n) => !names.includes(n)) : names;
    }
  }
  const name = [companyName, legalForm].filter((part) => part !== '').join(' ');
  return { name, address, managers, registeredOn };
}

/** Reads one registry answer (open-data XML). Pure, no network. With an EIK, only that company's deeds count. */
export function parseCompany(raw, eik) {
  const deeds = collectDeeds(raw);
  const own = eik === undefined ? deeds.filter((d) => d.attrs.UIC === deeds[0]?.attrs.UIC) : deeds.filter((d) => d.attrs.UIC === eik);
  return companyFromDeeds(own);
}

// ---------------------------------------------------------------- EIK check digit

export function isValidEik(eik) {
  if (!/^(\d{9}|\d{13})$/.test(eik)) return false;
  const d = [...eik].map(Number);
  const check = (weights, offset) => weights.reduce((sum, w, i) => sum + w * d[offset + i], 0) % 11;
  let c9 = check([1, 2, 3, 4, 5, 6, 7, 8], 0);
  if (c9 === 10) c9 = check([3, 4, 5, 6, 7, 8, 9, 10], 0) % 10;
  if (c9 !== d[8]) return false;
  if (eik.length === 9) return true;
  let c13 = check([2, 7, 3, 5], 8);
  if (c13 === 10) c13 = check([4, 9, 5, 7], 8) % 10;
  return c13 === d[12];
}

// ---------------------------------------------------------------- sources (К7: no workaround)

class Blocked extends Error {}

const robotsByOrigin = new Map();

async function robotsRules(origin) {
  if (!robotsByOrigin.has(origin)) {
    const res = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = res.ok ? await res.text() : '';
    const rules = [];
    let forAll = false;
    for (const line of body.split(/\r?\n/)) {
      const [key = '', ...rest] = line.replace(/#.*/, '').split(':');
      const value = rest.join(':').trim();
      if (/^user-agent$/i.test(key.trim())) forAll = value === '*';
      else if (forAll && /^disallow$/i.test(key.trim()) && value !== '') rules.push(value);
    }
    robotsByOrigin.set(origin, rules);
  }
  return robotsByOrigin.get(origin) ?? [];
}

async function fetchText(address) {
  const url = new URL(address);
  if (url.protocol !== 'https:') throw new Error(`само https адреси: ${address}`);
  const rule = (await robotsRules(url.origin)).find((r) => (url.pathname + url.search).startsWith(r));
  if (rule !== undefined) throw new Blocked(`забранено в ${url.origin}/robots.txt: "Disallow: ${rule}"`);
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await res.text();
  if (/captcha/i.test(body)) throw new Blocked(`сайтът иска CAPTCHA (${address}); скриптът не я заобикаля`);
  if (res.status === 403 || res.status === 429) throw new Blocked(`сайтът отказа автоматичен достъп: HTTP ${res.status}`);
  if (!res.ok) throw new Error(`регистърът отговори HTTP ${res.status}`);
  return body;
}

async function readSource(source) {
  if (/^[a-z]+:\/\//i.test(source)) return [await fetchText(source)];
  if (statSync(source).isDirectory()) {
    const files = readdirSync(source).filter((f) => f.toLowerCase().endsWith('.xml')).sort();
    return files.map((f) => readFileSync(join(source, f), 'utf8'));
  }
  return [readFileSync(source, 'utf8')];
}

/** One EIK from all sources, timed: every source is read again, as a lookup on adding a company would. */
async function lookup(eik, sources) {
  const started = performance.now();
  const deeds = [];
  for (const source of sources) {
    for (const raw of await readSource(source)) deeds.push(...collectDeeds(raw).filter((d) => d.attrs.UIC === eik));
  }
  return { company: companyFromDeeds(deeds), ms: Math.round(performance.now() - started) };
}

// ---------------------------------------------------------------- CLI

function formatAddress(a) {
  const parts = [
    a.country && `държава ${a.country}`,
    a.district && `област ${a.district}`,
    a.municipality && `община ${a.municipality}`,
    a.settlement,
    a.postCode && `п.к. ${a.postCode}`,
    a.area,
    a.housingEstate,
    [a.street, a.streetNumber && `№ ${a.streetNumber}`].filter(Boolean).join(' '),
    a.block && `бл. ${a.block}`,
    a.entrance && `вх. ${a.entrance}`,
    a.floor && `ет. ${a.floor}`,
    a.apartment && `ап. ${a.apartment}`,
  ];
  return parts.filter(Boolean).join('; ') || 'няма данни';
}

function parseArgs(argv) {
  const sources = [];
  const eiks = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--data') {
      const value = argv[i + 1];
      if (value !== undefined) sources.push(value);
      i += 1;
    } else eiks.push(argv[i]);
  }
  return { sources, eiks };
}

async function main(argv) {
  const { sources, eiks } = parseArgs(argv);
  if (sources.length === 0 || eiks.length === 0) {
    console.error('Пускане: node scripts/tr-trial/tr-trial.mjs --data <файл | папка | https-адрес> <ЕИК> <ЕИК> ...');
    return 2;
  }
  const times = [];
  for (const eik of eiks) {
    console.log(`ЕИК ${eik}`);
    if (!isValidEik(eik)) {
      console.log('  грешка: невалиден ЕИК (контролната цифра не съвпада)');
      continue;
    }
    try {
      const { company, ms } = await lookup(eik, sources);
      times.push(ms);
      if (company === null) {
        console.log(`  няма данни (${ms} ms)`);
        continue;
      }
      console.log(`  име: ${company.name || 'няма данни'}`);
      console.log(`  адрес: ${formatAddress(company.address)}`);
      console.log(`  управители: ${company.managers.join(', ') || 'няма данни'}`);
      console.log(`  дата на регистрация: ${company.registeredOn ?? 'няма данни'}`);
      console.log(`  време: ${ms} ms`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${error instanceof Blocked ? 'забранено' : 'грешка'}: ${message}`);
    }
  }
  if (times.length > 0) {
    const average = Math.round(times.reduce((s, t) => s + t, 0) / times.length);
    console.log(`Време за ${times.length} заявки: средно ${average} ms, най-бавно ${Math.max(...times)} ms`);
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
