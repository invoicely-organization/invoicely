// The file of the euro foreign exchange reference rates as the ECB serves it. The two texts are cut from the real
// files of 16.12.2026: eurofxref-daily.xml (attributes in single quotes, with new lines) and eurofxref-hist-90d.xml
// (attributes in double quotes, one line, the newest day first).
import { describe, expect, test } from 'vitest';
import { ecbRatesOf } from './ecb.js';

const DAILY = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
	<gesmes:subject>Reference rates</gesmes:subject>
	<gesmes:Sender>
		<gesmes:name>European Central Bank</gesmes:name>
	</gesmes:Sender>
	<Cube>
		<Cube time='2026-12-15'>
			<Cube currency='USD' rate='1.0733'/>
			<Cube currency='JPY' rate='173.92'/>
			<Cube currency='GBP' rate='0.83685'/>
			<Cube currency='IDR' rate='19765.89'/>
		</Cube>
	</Cube>
</gesmes:Envelope>`;

const HISTORY =
  '<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref"><gesmes:subject>Reference rates</gesmes:subject><gesmes:Sender><gesmes:name>European Central Bank</gesmes:name></gesmes:Sender><Cube>' +
  '<Cube time="2026-12-15"><Cube currency="USD" rate="1.0733"/><Cube currency="GBP" rate="0.83685"/></Cube>\n' +
  '<Cube time="2026-12-14"><Cube currency="USD" rate="1.0754"/><Cube currency="GBP" rate="0.83538"/></Cube>\n' +
  '<Cube time="2026-12-11"><Cube currency="USD" rate="1.082"/><Cube currency="GBP" rate="0.83505"/></Cube>\n' +
  '<Cube time="2025-12-31"><Cube currency="USD" rate="1.175"/><Cube currency="BGN" rate="1.9558"/></Cube>\n' +
  '</Cube></gesmes:Envelope>';

describe('the rates of a file of the ECB', () => {
  test('the file of the day: each currency with the rate as published and the day of the file', () => {
    expect(ecbRatesOf(DAILY, '2026-01-01')).toEqual([
      { currency: 'USD', date: '2026-12-15', rate: '1.0733', source: 'ecb' },
      { currency: 'JPY', date: '2026-12-15', rate: '173.92', source: 'ecb' },
      { currency: 'GBP', date: '2026-12-15', rate: '0.83685', source: 'ecb' },
      { currency: 'IDR', date: '2026-12-15', rate: '19765.89', source: 'ecb' },
    ]);
  });

  test('the file of the history: every day from `since` on, and none before it', () => {
    const rates = ecbRatesOf(HISTORY, '2026-12-14');
    expect(rates.map((rate) => `${rate.date} ${rate.currency} ${rate.rate}`)).toEqual([
      '2026-12-15 USD 1.0733',
      '2026-12-15 GBP 0.83685',
      '2026-12-14 USD 1.0754',
      '2026-12-14 GBP 0.83538',
    ]);
    expect(ecbRatesOf(HISTORY, '2026-01-01').some((rate) => rate.currency === 'BGN')).toBe(false);
  });

  test('a file with days but none from `since` on gives nothing', () => {
    expect(ecbRatesOf(DAILY, '2026-12-16')).toEqual([]);
  });

  test('a text that is not the file (a page of an error, an empty answer) is refused, not read as no rates', () => {
    expect(() => ecbRatesOf('<html><body>Service unavailable</body></html>', '2026-01-01')).toThrow();
    expect(() => ecbRatesOf('', '2026-01-01')).toThrow();
  });

  test('a rate that is not a positive decimal with up to 6 places is refused, never rounded', () => {
    expect(() => ecbRatesOf(DAILY.replace('1.0733', 'N/A'), '2026-01-01')).toThrow();
    expect(() => ecbRatesOf(DAILY.replace('1.0733', '1.07331234'), '2026-01-01')).toThrow();
    expect(() => ecbRatesOf(DAILY.replace('1.0733', '0'), '2026-01-01')).toThrow();
  });
});
