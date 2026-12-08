import { type Category, categoriesQuerySchema, VALIDATION_FAILED_MESSAGE } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of GET /companies/{companyId}/categories?group= (INV-116): a few rows of the table of Константин, the same
// for every company. The ids are made up and fixed, so the lines of the mock documents point to them.
export const categoryMockIds = {
  materials: '0193e2c0-1a2b-7c3d-8e4f-000000000003',
  internet: '0193e2c0-1a2b-7c3d-8e4f-000000000008',
  software: '0193e2c0-1a2b-7c3d-8e4f-000000000009',
  fuel: '0193e2c0-1a2b-7c3d-8e4f-000000000015',
  serviceSales: '0193e2c0-1a2b-7c3d-8e4f-0000000000b2',
  napPayment: '0193e2c0-1a2b-7c3d-8e4f-0000000000d7',
} as const;

const CATEGORIES: readonly Category[] = [
  { id: categoryMockIds.materials, code: '3', group: 'expense', title: 'Материали и консумативи', requiredDocument: null, userMessage: null },
  { id: categoryMockIds.internet, code: '8', group: 'expense', title: 'Телефон и интернет', requiredDocument: null, userMessage: null },
  { id: categoryMockIds.software, code: '9', group: 'expense', title: 'Софтуер и абонаменти', requiredDocument: null, userMessage: null },
  { id: categoryMockIds.fuel, code: '15', group: 'expense', title: 'Гориво и паркинг', requiredDocument: null, userMessage: null },
  { id: categoryMockIds.serviceSales, code: 'П2', group: 'income', title: 'Продажба на услуги', requiredDocument: null, userMessage: null },
  { id: categoryMockIds.napPayment, code: 'Д7', group: 'movement', title: 'Плащане към НАП', requiredDocument: null, userMessage: null },
];

export const categoriesHandlers = [
  http.get('*/api/v1/companies/:companyId/categories', ({ request }) => {
    const query = categoriesQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) {
      const fields = query.error.issues.map((i) => ({ path: i.path.map(String).join('.'), code: i.code, message: i.message }));
      return HttpResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: VALIDATION_FAILED_MESSAGE, details: { fields } } },
        { status: 400 },
      );
    }
    const items = CATEGORIES.filter((c) => c.group === query.data.group);
    return HttpResponse.json({ items, nextCursor: null });
  }),
];
