import { type FxRateAnswer, VALIDATION_FAILED_MESSAGE, fxRateQuerySchema } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of GET /companies/{companyId}/fx-rates (INV-115): made-up ECB rates (units of the currency for 1 euro).
// Every other currency, or a date before the rate, answers 404 FX_RATE_NOT_FOUND.
const RATES: readonly FxRateAnswer[] = [
  { currency: 'USD', rate: '1.080000', rateDate: '2026-11-27', source: 'ecb' },
  { currency: 'GBP', rate: '0.875000', rateDate: '2026-11-27', source: 'ecb' },
];

// "2026-11-30" -> "30.11.2026"
function bgDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day ?? ''}.${month ?? ''}.${year ?? ''}`;
}

export const fxRatesHandlers = [
  http.get('*/api/v1/companies/:companyId/fx-rates', ({ request }) => {
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = fxRateQuerySchema.safeParse(query);
    if (!parsed.success) {
      return HttpResponse.json({ error: { code: 'VALIDATION_FAILED', message: VALIDATION_FAILED_MESSAGE } }, { status: 400 });
    }
    const { currency, date } = parsed.data;
    // The last rate with a date up to `date`; ISO dates compare as text.
    const found = RATES.filter((r) => r.currency === currency && r.rateDate <= date)
      .sort((a, b) => b.rateDate.localeCompare(a.rateDate))
      .at(0);
    if (found === undefined) {
      return HttpResponse.json(
        { error: { code: 'FX_RATE_NOT_FOUND', message: `Няма курс на ЕЦБ за ${currency} до ${bgDate(date)}` } },
        { status: 404 },
      );
    }
    return HttpResponse.json(found);
  }),
];
