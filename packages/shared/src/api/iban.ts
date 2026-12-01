// The IBAN of a bank account (INV-92): the check by ISO 13616 and the bank of a Bulgarian IBAN. One rule for the api and
// the web: the form says "Невалиден IBAN" and fills "Банка" with the same functions the api checks with.

// What the user types: "bg21 stsa 9300 0012 3456 78" is "BG21STSA93000012345678" (INV-92 К3).
export function normalizeIban(text: string): string {
  return text.replace(/\s+/g, '').toUpperCase();
}

// ISO 13616-1: two letters of the country, two check digits, then 11 to 30 letters and digits (15 to 34 in all).
const IBAN_FORMAT = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
// A Bulgarian IBAN by Наредба № 13 на БНБ: 22 characters, "BG", 2 check digits, the bank of 4 letters (characters 5
// to 8, the first four of its BIC), the БАЕ of 4 digits, the kind of account of 2 digits and 8 letters or digits of the
// bank. Source: БНБ, „Международен номер на банкова сметка IBAN“, https://www.bnb.bg/PaymentSystem/PSIBAN/index.htm,
// read on 01.12.2026.
const BG_IBAN_FORMAT = /^BG\d{2}[A-Z]{4}\d{6}[A-Z0-9]{8}$/;

// ISO 13616 (the check digits by ISO 7064 MOD 97-10): the first four characters go to the end, every letter becomes two
// digits (A = 10 ... Z = 35), and the number divided by 97 leaves 1. The number is long, so it is divided piece by piece.
function mod97(iban: string): number {
  const moved = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let rest = 0;
  for (const char of moved) {
    const value = Number.parseInt(char, 36);
    rest = (rest * (value >= 10 ? 100 : 10) + value) % 97;
  }
  return rest;
}

/** A normalized IBAN that passes the check of ISO 13616 for every country, and the format of BNB for BG (К2, К11). */
export function isValidIban(iban: string): boolean {
  if (!IBAN_FORMAT.test(iban)) return false;
  if (iban.startsWith('BG') && !BG_IBAN_FORMAT.test(iban)) return false;
  return mod97(iban) === 1;
}

// The banks and the other payment service providers of the register of BNB, by the code of 4 letters that a Bulgarian
// IBAN carries in characters 5 to 8 (the first four of the BIC). Source: БНБ, „Регистър на БАЕ кодовете, предоставени от
// БНБ на доставчици на платежни услуги (ДПУ) от 13.11.2026“,
// https://www.bnb.bg/RegistersAndServices/RSBAEAndBIC/index.htm, read on 01.12.2026. The name is the one of the register
// without the legal form and the branch („Банка ДСК АД“ is „Банка ДСК“), as the screen shows it (INV-92 К3).
export const BG_BANKS: Readonly<Record<string, string>> = {
  BGUS: 'Българо-американска кредитна банка',
  BIGK: 'Бигбанк',
  BNBG: 'Българска народна банка',
  BNPA: 'БНП Париба',
  BPBI: 'Юробанк България',
  BUIN: 'Алианц Банк България',
  CECB: 'Централна кооперативна банка',
  CITI: 'Ситибанк Европа',
  CREX: 'Токуда Банк',
  DEMI: 'Търговска банка Д',
  DPCD: 'Датекс Пеймънт Технолоджи',
  EAPS: 'Изи пеймънт Сървисиз',
  EBPB: 'Ебури Партнърс Белгия',
  ECFE: 'Еконт Финансови услуги',
  ESPY: 'Изипей',
  FINV: 'Първа инвестиционна банка',
  IABG: 'Интернешънъл Асет Банк',
  INGB: 'ИНГ Банк',
  INTF: 'Айкарт',
  IORT: 'Инвестбанк',
  IUTE: 'ЮтеПей',
  MYFN: 'Майфин',
  NASB: 'Българска банка за развитие',
  PATC: 'Пейнетикс',
  PRCB: 'ПроКредит Банк (България)',
  PYMN: 'ПейМен Груп',
  SOMB: 'Общинска банка',
  STSA: 'Банка ДСК',
  TACD: 'Транзактиз',
  TBIB: 'ТИ БИ АЙ Банк',
  TCZB: 'Те-Дже Зираат Банкасъ',
  TEPJ: 'Тенен Пеймънтс',
  TEXI: 'Тексим Банк',
  TRIV: 'Транскарт Файненшъл Сървисис',
  TRUD: 'ПейНовус',
  UBBS: 'Обединена българска банка',
  UNCR: 'УниКредит Булбанк',
  VGAG: 'Аскори Банк',
};

/** The bank code of a valid Bulgarian IBAN (characters 5 to 8), else null: a foreign IBAN has no such code here. */
export function bgBankCodeOf(iban: string): string | null {
  return iban.startsWith('BG') && isValidIban(iban) ? iban.slice(4, 8) : null;
}

/** The bank of a valid Bulgarian IBAN by its code; null for a foreign IBAN or a code the register does not know (К11). */
export function bankNameOfIban(iban: string): string | null {
  const code = bgBankCodeOf(iban);
  return code === null ? null : (BG_BANKS[code] ?? null);
}
