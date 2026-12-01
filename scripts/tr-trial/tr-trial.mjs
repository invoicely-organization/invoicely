// INV-78: one-day trial of the Commercial Register (ТР) data. Not product code: nothing in apps/ or packages/ uses it.
//
// Command (К8): node scripts/tr-trial/tr-trial.mjs --data <daily-file.xml> <EIK> [<EIK> ...]
//   e.g.        node scripts/tr-trial/tr-trial.mjs --data ~/Downloads/tr-2026-11-28.xml <EIK1> <EIK2>
//
// --data is a daily open-data file of the Commercial Register, downloaded by hand from data.egov.bg (the set
// "Търговски регистър - списък набори данни" of Агенция по вписванията); see README.md. --data may be given more
// than once; every file is searched and the later file wins for a field that changed again.
//
// An http(s) address is accepted only if the site's robots.txt allows it. The script never works around a ban on
// automated access or a CAPTCHA (К7): data.egov.bg/robots.txt has "User-agent: *" and "Disallow: /", so an
// https://data.egov.bg/... address stops with "забранено в https://data.egov.bg/robots.txt". A 403, a 429 or a
// CAPTCHA page is reported as an error for that EIK, without a retry.
//
// For every EIK it prints the name, the address in parts, the managers, the registration date and the time in ms
// (К8). An EIK that is not in the files gives "няма данни"; an error is printed and the script goes on with the next
// EIK (К9). At the end it prints the average and the slowest time (К4).
//
// The register files hold only the fields changed that day, so a company can be in a file without its address or
// managers. The registration date is printed only for a company registered that day (UIC with IsNew="true"); the
// FieldEntryDate of any other company is the date of the change, not of the registration.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const NO_DATA = 'няма данни';
const FETCH_TIMEOUT_MS = 30_000;

const ADDRESS_FIELDS = [
  ['district', 'District'],
  ['municipality', 'Municipality'],
  ['settlement', 'Settlement'],
  ['area', 'Area'],
  ['postCode', 'PostCode'],
  ['housingEstate', 'HousingEstate'],
  ['street', 'Street'],
  ['streetNumber', 'StreetNumber'],
  ['block', 'Block'],
  ['entrance', 'Entrance'],
  ['floor', 'Floor'],
  ['apartment', 'Apartment'],
];

const ADDRESS_LABELS = {
  district: 'област',
  municipality: 'община',
  settlement: 'населено място',
  area: 'район',
  postCode: 'пощенски код',
  housingEstate: 'ж.к.',
  street: 'улица',
  streetNumber: 'номер',
  block: 'блок',
  entrance: 'вход',
  floor: 'етаж',
  apartment: 'апартамент',
};

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeXml(text) {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function attribute(attrs, name) {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs);
  return match ? decodeXml(match[1]) : null;
}

// Every element <tag ...>inner</tag> or <tag .../> in xml, with its attributes and inner text. The register files
// do not nest an element in one of the same name, so a non-greedy match is enough here.
function elements(xml, tag) {
  const re = new RegExp(`<${tag}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
  const found = [];
  for (const match of xml.matchAll(re)) {
    found.push({ attrs: match[1] ?? '', inner: match[2] ?? '' });
  }
  return found;
}

function firstText(xml, tag) {
  const [first] = elements(xml, tag);
  return first ? decodeXml(first.inner) : null;
}

/**
 * Reads one company from a daily file of the Commercial Register.
 * @param {string} xml the file's text
 * @param {string} eik the EIK (UIC) to look for
 * @returns {{ name: string, address: Record<string, string | null> | null, managers: string[],
 *   registeredOn: string | null } | null} null when the EIK is not in the file
 */
export function parseCompany(xml, eik) {
  const deedRe = new RegExp(
    `<Deed\\s[^>]*\\bUIC="${escapeRegExp(eik)}"[^>]*?(?:/>|>([\\s\\S]*?)</Deed>)`,
    'g',
  );
  const deeds = [...xml.matchAll(deedRe)];
  if (deeds.length === 0) return null;

  let name = null;
  let address = null;
  let managers = [];
  let registeredOn = null;

  for (const deed of deeds) {
    const inner = deed[1] ?? '';
    name = firstText(inner, 'Company') ?? name ?? attribute(deed[0].slice(0, deed[0].indexOf('>')), 'CompanyName');

    for (const seat of elements(inner, 'Seat')) {
      const [addr] = elements(seat.inner, 'Address');
      if (!addr) continue;
      address = {};
      for (const [key, tag] of ADDRESS_FIELDS) address[key] = firstText(addr.inner, tag);
    }

    for (const block of elements(inner, 'Managers')) {
      managers = elements(block.inner, 'Manager')
        .map((manager) => {
          const [person] = elements(manager.inner, 'Person');
          return person ? firstText(person.inner, 'Name') : null;
        })
        .filter((managerName) => managerName !== null && managerName !== '');
    }

    for (const uic of elements(inner, 'UIC')) {
      if (attribute(uic.attrs, 'IsNew') !== 'true') continue;
      const date = /^(\d{4}-\d{2}-\d{2})T/.exec(attribute(uic.attrs, 'FieldEntryDate') ?? '');
      if (date) registeredOn = date[1];
    }
  }

  return { name: name ?? '', address, managers, registeredOn };
}

/** True when the EIK has 9 or 13 digits and valid check digits (the BULSTAT algorithm). */
export function isValidEik(eik) {
  if (!/^(\d{9}|\d{13})$/.test(eik)) return false;
  const d = [...eik].map(Number);
  const check = (digits, first, second) => {
    let sum = digits.reduce((acc, digit, i) => acc + digit * first[i], 0) % 11;
    if (sum === 10) sum = digits.reduce((acc, digit, i) => acc + digit * second[i], 0) % 11;
    return sum === 10 ? 0 : sum;
  };
  if (check(d.slice(0, 8), [1, 2, 3, 4, 5, 6, 7, 8], [3, 4, 5, 6, 7, 8, 9, 10]) !== d[8]) return false;
  if (d.length === 9) return true;
  return check(d.slice(8, 12), [2, 7, 3, 5], [4, 9, 5, 7]) === d[12];
}

// robots.txt: the Disallow rules of the group "User-agent: *". Enough for a trial; it does not read Allow overrides.
async function assertRobotsAllow(url) {
  const robotsUrl = new URL('/robots.txt', url).href;
  const response = await globalThis.fetch(robotsUrl, { signal: globalThis.AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (response.status === 404) return;
  if (!response.ok) throw new Error(`robots.txt не се прочете (HTTP ${response.status}): ${robotsUrl}`);
  const lines = (await response.text()).split(/\r?\n/).map((line) => line.replace(/#.*/, '').trim());
  let inStarGroup = false;
  for (const line of lines) {
    const [field, ...rest] = line.split(':');
    const value = rest.join(':').trim();
    const key = (field ?? '').trim().toLowerCase();
    if (key === 'user-agent') inStarGroup = value === '*';
    else if (key === 'disallow' && inStarGroup && value !== '' && url.pathname.startsWith(value)) {
      throw new Error(`забранено в ${robotsUrl} ("Disallow: ${value}"); файлът се сваля ръчно и се подава като път`);
    }
  }
}

async function readSource(source) {
  if (!/^https?:\/\//i.test(source)) return readFile(source, 'utf8');
  const url = new URL(source);
  await assertRobotsAllow(url);
  const response = await globalThis.fetch(url, { signal: globalThis.AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  const body = await response.text();
  if (response.status === 403 || response.status === 429) {
    throw new Error(`регистърът отказа достъп (HTTP ${response.status}); не опитваме отново`);
  }
  if (!response.ok) throw new Error(`регистърът не отговори (HTTP ${response.status})`);
  if (/captcha/i.test(body)) throw new Error('регистърът иска CAPTCHA; скриптът не я заобикаля');
  return body;
}

// One request for one EIK: read every source and look the EIK up; the later source wins for a field it carries.
export async function lookUp(sources, eik) {
  let company = null;
  for (const source of sources) {
    const found = parseCompany(await readSource(source), eik);
    if (!found) continue;
    company = company
      ? {
          name: found.name || company.name,
          address: found.address ?? company.address,
          managers: found.managers.length > 0 ? found.managers : company.managers,
          registeredOn: found.registeredOn ?? company.registeredOn,
        }
      : found;
  }
  return company;
}

function formatCompany(company) {
  const lines = [`  име: ${company.name || NO_DATA}`];
  if (company.address) {
    lines.push('  адрес:');
    for (const [key] of ADDRESS_FIELDS) lines.push(`    ${ADDRESS_LABELS[key]}: ${company.address[key] ?? NO_DATA}`);
  } else {
    lines.push(`  адрес: ${NO_DATA}`);
  }
  lines.push(`  управители: ${company.managers.length > 0 ? company.managers.join('; ') : NO_DATA}`);
  lines.push(`  дата на регистрация: ${company.registeredOn ?? NO_DATA}`);
  return lines;
}

function parseArgs(argv) {
  const sources = [];
  const eiks = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--data') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error('--data иска път до файл');
      sources.push(value);
      i += 1;
    } else {
      eiks.push(argv[i]);
    }
  }
  if (sources.length === 0 || eiks.length === 0) {
    throw new Error('употреба: node scripts/tr-trial/tr-trial.mjs --data <файл.xml> <ЕИК> [<ЕИК> ...]');
  }
  return { sources, eiks };
}

async function main() {
  const out = (line) => process.stdout.write(`${line}\n`);
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
    return;
  }

  const times = [];
  for (const eik of args.eiks) {
    out(`ЕИК ${eik}`);
    if (!isValidEik(eik)) out('  предупреждение: ЕИК-ът не минава проверката на контролната цифра');
    const started = performance.now();
    try {
      const company = await lookUp(args.sources, eik);
      const ms = Math.round(performance.now() - started);
      times.push(ms);
      for (const line of company ? formatCompany(company) : [`  ${NO_DATA}`]) out(line);
      out(`  време: ${ms} ms`);
    } catch (error) {
      const ms = Math.round(performance.now() - started);
      out(`  грешка: ${error instanceof Error ? error.message : String(error)}`);
      out(`  време: ${ms} ms`);
    }
  }

  if (times.length > 0) {
    const average = Math.round(times.reduce((sum, ms) => sum + ms, 0) / times.length);
    out(`Заявки: ${times.length}; средно ${average} ms; най-бавно ${Math.max(...times)} ms`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}
