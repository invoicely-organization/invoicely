// INV-88 К2–К7, the pure part of ADR-001 §8 and ADR-010 "Приоритет по законовия срок": the state of a company (red
// "спешно", yellow "има работа", green "наред"), its one next action, and the order of „Днес“ and of the list.
//   | червено | законов срок е изтекъл или е до 3 дни без подаване; или има отворена блокираща или критична находка |
//   | жълто   | има работа: отворено предупреждение, документи за преглед; или законов срок след 4 до 7 дни без подаване |
//   | зелено  | нищо от горното |
//   "Следващото действие е едно на фирма, по реда: най-близкият законов срок без подаване (изтеклите първи); после
//   блокиращите и критичните находки; после документите за преглед."
//   "Редът в „Днес“: (1) най-близкият законов срок без подаване, изтеклите първи; (2) повече блокиращи и критични находки
//   първо; (3) повече документи за преглед първо; (4) името."
// "В тестовете днес е 30.11.2026, освен ако критерият казва друго." The deadlines are those of INV-86 (ДДС до 14-о,
// обр. 1 и обр. 6 до 25-о, moved off the non-working days): 14.10.2026, 16.11.2026 (14.11 is a Saturday), 14.12.2026.
import { describe, expect, test } from 'vitest';
import { companySummary, compareDashboardCompanies, type DashboardOrderItem, type OpenDeadline, type SummaryInput } from './index.js';

const TODAY = '2026-11-30';
const NO_FINDINGS = { blocking: 0, critical: 0, warning: 0 };

const VAT_09: OpenDeadline = { ruleCode: 'vat_return', period: '2026-09', dueDate: '2026-10-14' };
const FORMS_09: OpenDeadline = { ruleCode: 'nra_forms_1_6', period: '2026-09', dueDate: '2026-10-26' };
const VAT_10: OpenDeadline = { ruleCode: 'vat_return', period: '2026-10', dueDate: '2026-11-16' };
const VAT_11: OpenDeadline = { ruleCode: 'vat_return', period: '2026-11', dueDate: '2026-12-14' };
const VAT_12: OpenDeadline = { ruleCode: 'vat_return', period: '2026-12', dueDate: '2027-01-14' };

function input(over: Partial<SummaryInput>): SummaryInput {
  return { today: TODAY, deadlines: [], findings: NO_FINDINGS, documentsToReview: 0, ...over };
}

describe('К2, К3, К4: the state and the next action of a company', () => {
  test('К2: start 01.09.2026, ДДС, nothing submitted: red, next action ДДС за 09.2026, passed on 14.10.2026', () => {
    const s = companySummary(input({ deadlines: [VAT_11, VAT_10, FORMS_09, VAT_09, VAT_12] }));
    expect(s.state).toBe('red');
    expect(s.nextAction).toEqual({ kind: 'vat_return', period: '2026-09', dueDate: '2026-10-14' });
    expect(s.nextDueDate).toBe('2026-10-14');
  });

  test('К3: start 01.11.2026 with the warning „Липсват данни за фактура“ and no deadline: yellow; the next action is the warning', () => {
    const s = companySummary(input({ findings: { blocking: 0, critical: 0, warning: 1 } }));
    expect(s.state).toBe('yellow');
    expect(s.nextAction).toEqual({ kind: 'findings', period: null, dueDate: null });
    expect(s.warningFindings).toBe(1);
    expect(s.nextDueDate).toBeNull();
  });

  test('К3: the same warning with a far deadline (ДДС за 11.2026, in 14 days): yellow, the next action is the deadline', () => {
    const s = companySummary(input({ deadlines: [VAT_11], findings: { blocking: 0, critical: 0, warning: 1 } }));
    expect(s.state).toBe('yellow');
    expect(s.nextAction).toEqual({ kind: 'vat_return', period: '2026-11', dueDate: '2026-12-14' });
  });

  test('К4: start 01.11.2026, ДДС, all the data: green, next action ДДС за 11.2026 due 14.12.2026', () => {
    const s = companySummary(input({ deadlines: [VAT_12, VAT_11] }));
    expect(s.state).toBe('green');
    expect(s.nextAction).toEqual({ kind: 'vat_return', period: '2026-11', dueDate: '2026-12-14' });
  });

  test('К4: a company with no deadline and no work: green, no next action', () => {
    const s = companySummary(input({}));
    expect(s.state).toBe('green');
    expect(s.nextAction).toBeNull();
    expect([s.blockingFindings, s.criticalFindings, s.warningFindings, s.documentsToReview]).toEqual([0, 0, 0, 0]);
  });
});

describe('К5: ДДС за 11.2026 (до 14.12.2026), not submitted, no other work', () => {
  const on = (today: string) => companySummary(input({ today, deadlines: [VAT_11] })).state;

  test('К5: green on 06.12.2026 (8 days)', () => {
    expect(on('2026-12-06')).toBe('green');
  });

  test('К5: yellow on 07.12.2026 (7 days) and on 10.12.2026 (4 days)', () => {
    expect(on('2026-12-07')).toBe('yellow');
    expect(on('2026-12-10')).toBe('yellow');
  });

  test('К5: red on 11.12.2026 (3 days), on the day itself and after it', () => {
    expect(on('2026-12-11')).toBe('red');
    expect(on('2026-12-14')).toBe('red');
    expect(on('2026-12-15')).toBe('red');
  });
});

describe('К6: an open blocking or critical finding makes the company red, even without a near deadline', () => {
  test('К6: a blocking finding and a deadline in 14 days: red; the next action stays the deadline, with the finding counted', () => {
    const s = companySummary(input({ deadlines: [VAT_11], findings: { blocking: 1, critical: 0, warning: 0 } }));
    expect(s.state).toBe('red');
    expect(s.nextAction).toEqual({ kind: 'vat_return', period: '2026-11', dueDate: '2026-12-14' });
    expect(s.blockingFindings).toBe(1);
  });

  test('К6: a critical finding and no deadline at all: red, the next action is the findings', () => {
    const s = companySummary(input({ findings: { blocking: 0, critical: 2, warning: 1 } }));
    expect(s.state).toBe('red');
    expect(s.nextAction).toEqual({ kind: 'findings', period: null, dueDate: null });
    expect([s.criticalFindings, s.warningFindings]).toEqual([2, 1]);
  });

  test('ADR-001 §8: documents to review make the company yellow; with no deadline and no finding they are the next action', () => {
    const s = companySummary(input({ documentsToReview: 3 }));
    expect(s.state).toBe('yellow');
    expect(s.nextAction).toEqual({ kind: 'documents_review', period: null, dueDate: null });
  });

  test('ADR-001 §8: blocking and critical findings come before the documents, the documents before the warnings', () => {
    expect(companySummary(input({ documentsToReview: 3, findings: { blocking: 1, critical: 0, warning: 0 } })).nextAction?.kind).toBe('findings');
    expect(companySummary(input({ documentsToReview: 3, findings: { blocking: 0, critical: 0, warning: 2 } })).nextAction?.kind).toBe('documents_review');
  });
});

describe('К7: the order of „Днес“ and of the list', () => {
  const item = (name: string, over: Partial<DashboardOrderItem> = {}): DashboardOrderItem => ({
    name,
    state: 'red',
    nextDueDate: null,
    blockingFindings: 0,
    criticalFindings: 0,
    documentsToReview: 0,
    ...over,
  });
  const order = (items: DashboardOrderItem[]) => [...items].sort(compareDashboardCompanies).map((i) => i.name);

  test('К7: „ДДС за 09.2026, изтекъл преди 47 дни“ is above „ДДС за 10.2026, изтекъл преди 14 дни“', () => {
    expect(order([item('Фирма А ЕООД', { nextDueDate: '2026-11-16' }), item('Фирма Б ООД', { nextDueDate: '2026-10-14' })])).toEqual([
      'Фирма Б ООД',
      'Фирма А ЕООД',
    ]);
  });

  test('К7: two companies with the same deadline and no findings are by name; a company without a deadline is after them', () => {
    expect(
      order([
        item('Фирма В ЕООД', { state: 'yellow' }),
        item('Фирма Б ООД', { nextDueDate: '2026-10-14' }),
        item('Фирма А ЕООД', { nextDueDate: '2026-10-14' }),
      ]),
    ).toEqual(['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД']);
  });

  test('ADR-001 §8: on the same deadline more blocking and critical findings first, then more documents to review', () => {
    expect(
      order([
        item('Фирма А ЕООД', { nextDueDate: '2026-10-14' }),
        item('Фирма Б ООД', { nextDueDate: '2026-10-14', documentsToReview: 2 }),
        item('Фирма В ЕООД', { nextDueDate: '2026-10-14', criticalFindings: 1 }),
        item('Фирма Г ЕООД', { nextDueDate: '2026-10-14', blockingFindings: 1, criticalFindings: 1 }),
      ]),
    ).toEqual(['Фирма Г ЕООД', 'Фирма В ЕООД', 'Фирма Б ООД', 'Фирма А ЕООД']);
  });

  test('К10: in the list the red and yellow ones come first in that order, then the green ones by name (in any case)', () => {
    expect(
      order([
        item('фирма я ООД', { state: 'green', nextDueDate: '2026-12-14' }),
        item('Фирма Б ООД', { state: 'green', nextDueDate: '2026-12-14' }),
        item('Фирма Ю ЕООД', { state: 'yellow', nextDueDate: '2026-12-07' }),
        item('Фирма А ЕООД', { state: 'green', nextDueDate: null }),
        item('Фирма Ц ЕООД', { state: 'red', nextDueDate: '2026-10-14' }),
      ]),
    ).toEqual(['Фирма Ц ЕООД', 'Фирма Ю ЕООД', 'Фирма А ЕООД', 'Фирма Б ООД', 'фирма я ООД']);
  });
});
