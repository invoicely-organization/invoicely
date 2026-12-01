// INV-78: one-day trial of the Commercial Register (ТР) data. К10 is the only automated test of the trial
// ("Готово е, когато": "К10 има автоматичен тест с номера си в името; това е единственият тест на пробата").
// К8, К9 and К11 the reviewer checks by running the script and reading the diff; К1–К7 and К12 are the summary.
//
// Run: node --test scripts/tr-trial/tr-trial.test.mjs (not part of `pnpm test`: К11 allows changes only in
// scripts/tr-trial/, so the root vitest and e2e globs are not widened for it)
//
// Contract this test fixes (the task names `parseCompany`, `registeredOn` and the real daily-file format, but no
// module path or signature, so these are decided here):
//   - module: scripts/tr-trial/tr-trial.mjs; importing it does not run the command line part and touches no network.
//   - export parseCompany(xml: string, eik: string) -> {
//       name: string,                       // the company name as the register writes it
//       address: { district, municipality, settlement, area, postCode, housingEstate, street, streetNumber,
//                  block, entrance, floor, apartment },  // Seat/Address/* in camelCase, strings
//       managers: string[],                 // Managers/Manager/Person/Name, in file order
//       registeredOn: string | null,        // 'YYYY-MM-DD' from FieldEntryDate of UIC, only when IsNew="true"
//     } | null                              // null when the EIK is not in the file
//
// The sample below is the "примерен отговор с измислени данни" of К10, in the format of the daily open-data file
// described in the task ("Проверката в източниците", К5 and "Какво значи това за скрипта и примера" т. 1 и 2).
// Every name, address and EIK in it is invented. The EIKs start with 9 and have a valid check digit
// (Agent notes: "измислен ЕИК с вярна контролна цифра"): 912345671 and 987654322.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const NEW_COMPANY_EIK = '912345671'; // invented; weights 1..8 give 177 mod 11 = 1
const CHANGED_COMPANY_EIK = '987654322'; // invented; weights 1..8 give 156 mod 11 = 2

const SAMPLE = `<?xml version="1.0" encoding="utf-8"?>
<Message>
  <Body>
    <Deeds>
      <Deed DeedStatus="N" CompanyName="Родопска Билка" GUID="00000000-0000-0000-0000-000000000001" LegalForm="EOOD" UIC="${NEW_COMPANY_EIK}">
        <SubDeed SubUICType="MainCircumstances">
          <UIC FieldIdent="00010" FieldOperation="Add" FieldEntryNumber="20261128100001" FieldEntryDate="2026-11-28T10:15:42" IsNew="true"><Text>${NEW_COMPANY_EIK}</Text></UIC>
          <Company FieldIdent="00020" FieldOperation="Add" FieldEntryNumber="20261128100001" FieldEntryDate="2026-11-28T10:15:42">Родопска Билка</Company>
          <LegalForm FieldIdent="00030" FieldOperation="Add" FieldEntryNumber="20261128100001" FieldEntryDate="2026-11-28T10:15:42" Code="EOOD" Text="Еднолично дружество с ограничена отговорност"/>
          <Seat FieldIdent="00050" FieldOperation="Add" FieldEntryNumber="20261128100001" FieldEntryDate="2026-11-28T10:15:42">
            <Address>
              <Country>БЪЛГАРИЯ</Country>
              <District>Смолян</District>
              <DistrictEkatte>21</DistrictEkatte>
              <Municipality>Смолян</Municipality>
              <MunicipalityEkatte>SML31</MunicipalityEkatte>
              <Settlement>гр. Смолян</Settlement>
              <SettlementEKATTE>67653</SettlementEKATTE>
              <Area>Устово</Area>
              <PostCode>4700</PostCode>
              <HousingEstate>Нов център</HousingEstate>
              <Street>бул. България</Street>
              <StreetNumber>14</StreetNumber>
              <Block>3</Block>
              <Entrance>Б</Entrance>
              <Floor>2</Floor>
              <Apartment>7</Apartment>
            </Address>
          </Seat>
          <Managers FieldIdent="00070" FieldOperation="Add" FieldEntryNumber="20261128100001" FieldEntryDate="2026-11-28T10:15:42">
            <Manager>
              <Person><Name>Велина Стоянова Каменова</Name><Indent>3f1c9a0e5b7d2c4a</Indent><IndentType>EGN</IndentType><CountryName>БЪЛГАРИЯ</CountryName></Person>
            </Manager>
            <Manager>
              <Person><Name>Пламен Огнянов Делчев</Name><Indent>8b2e4d6f1a3c5e7b</Indent><IndentType>EGN</IndentType><CountryName>БЪЛГАРИЯ</CountryName></Person>
            </Manager>
          </Managers>
        </SubDeed>
      </Deed>
      <Deed DeedStatus="E" CompanyName="Дунавски Строител" GUID="00000000-0000-0000-0000-000000000002" LegalForm="OOD" UIC="${CHANGED_COMPANY_EIK}">
        <SubDeed SubUICType="MainCircumstances">
          <UIC FieldIdent="00010" FieldOperation="Add" FieldEntryNumber="20261128100002" FieldEntryDate="2026-11-28T11:02:07" IsNew="false"><Text>${CHANGED_COMPANY_EIK}</Text></UIC>
          <Company FieldIdent="00020" FieldOperation="Add" FieldEntryNumber="20261128100002" FieldEntryDate="2026-11-28T11:02:07">Дунавски Строител</Company>
          <LegalForm FieldIdent="00030" FieldOperation="Add" FieldEntryNumber="20261128100002" FieldEntryDate="2026-11-28T11:02:07" Code="OOD" Text="Дружество с ограничена отговорност"/>
          <Seat FieldIdent="00050" FieldOperation="Add" FieldEntryNumber="20261128100002" FieldEntryDate="2026-11-28T11:02:07">
            <Address>
              <Country>БЪЛГАРИЯ</Country>
              <District>Русе</District>
              <Municipality>Русе</Municipality>
              <Settlement>гр. Русе</Settlement>
              <Area>Център</Area>
              <PostCode>7000</PostCode>
              <HousingEstate>Възраждане</HousingEstate>
              <Street>ул. Александровска</Street>
              <StreetNumber>52</StreetNumber>
              <Block>11</Block>
              <Entrance>А</Entrance>
              <Floor>4</Floor>
              <Apartment>16</Apartment>
            </Address>
          </Seat>
          <Managers FieldIdent="00070" FieldOperation="Add" FieldEntryNumber="20261128100002" FieldEntryDate="2026-11-28T11:02:07">
            <Manager>
              <Person><Name>Деян Йорданов Маринов</Name><Indent>5d7f9b1c3e5a7c9e</Indent><IndentType>EGN</IndentType><CountryName>БЪЛГАРИЯ</CountryName></Person>
            </Manager>
          </Managers>
        </SubDeed>
      </Deed>
    </Deeds>
  </Body>
</Message>
`;

async function loadParseCompany() {
  const mod = await import('./tr-trial.mjs');
  assert.equal(typeof mod.parseCompany, 'function', 'tr-trial.mjs exports parseCompany');
  return mod.parseCompany;
}

// К10: "Когато тестът подаде на скрипта примерния отговор с измислени данни, тогава скриптът вади от него името,
// адреса на части, управителите и датата на регистрация."
test('К10: parseCompany extracts name, address in parts, managers and registration date from the sample', async () => {
  const parseCompany = await loadParseCompany();
  const company = parseCompany(SAMPLE, NEW_COMPANY_EIK);
  assert.ok(company, 'the sample has the company 912345671');

  assert.equal(company.name, 'Родопска Билка'); // К10 "името": Company of the sample

  // К10 "адреса на части"; the parts are the Seat/Address fields listed in the task, К5
  assert.equal(company.address.district, 'Смолян');
  assert.equal(company.address.municipality, 'Смолян');
  assert.equal(company.address.settlement, 'гр. Смолян');
  assert.equal(company.address.area, 'Устово');
  assert.equal(company.address.postCode, '4700');
  assert.equal(company.address.housingEstate, 'Нов център');
  assert.equal(company.address.street, 'бул. България');
  assert.equal(company.address.streetNumber, '14');
  assert.equal(company.address.block, '3');
  assert.equal(company.address.entrance, 'Б');
  assert.equal(company.address.floor, '2');
  assert.equal(company.address.apartment, '7');

  // К10 "управителите": Managers/Manager/Person/Name (task, К5), in file order
  assert.deepEqual(company.managers, ['Велина Стоянова Каменова', 'Пламен Огнянов Делчев']);

  // К10 "датата на регистрация": FieldEntryDate of UIC with IsNew="true" (task, "Какво значи това" т. 1 и 2)
  assert.equal(company.registeredOn, '2026-11-28');
});

// К10 with the rule of "Какво значи това за скрипта и примера" т. 1: "registeredOn се извежда само при UIC с
// IsNew="true", иначе „няма данни“". FieldEntryDate of a changed company is the day of the change, not its registration.
test('К10: parseCompany picks the asked EIK and gives no registration date for a company that is not new', async () => {
  const parseCompany = await loadParseCompany();
  const company = parseCompany(SAMPLE, CHANGED_COMPANY_EIK);
  assert.ok(company, 'the sample has the company 987654322');

  assert.equal(company.name, 'Дунавски Строител'); // К10 "името"
  assert.equal(company.address.settlement, 'гр. Русе'); // К10 "адреса на части"
  assert.equal(company.address.postCode, '7000'); // К10 "адреса на части"
  assert.equal(company.address.street, 'ул. Александровска'); // К10 "адреса на части"
  assert.equal(company.address.streetNumber, '52'); // К10 "адреса на части"
  assert.deepEqual(company.managers, ['Деян Йорданов Маринов']); // К10 "управителите"
  assert.equal(company.registeredOn ?? null, null); // т. 1: IsNew="false", so no registration date
});
