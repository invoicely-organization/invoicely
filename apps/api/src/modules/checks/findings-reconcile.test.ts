// INV-84 "Готово е, когато": "Правилата за сверка 1 до 4 и S11 имат и отделни тестове на `checks`, без база."
// The four rules of ADR-010 "Стабилният ключ на находката" as a pure function of the module `checks`.
//
// Contract assumed (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - apps/api/src/modules/checks/findings-reconcile.ts exports
//     reconcileFindings({ ranCheckCodes, existing, drafts }): { create, update, autoClose }
//   ranCheckCodes: the codes of the checks that ran in this execution (for one company and period);
//   existing: the stored findings of that company and period: { id, checkCode, fingerprint, status }, status one of
//             'open' | 'resolved' | 'dismissed' | 'auto_closed' (ADR-003 §17);
//   drafts: what the checks returned: { checkCode, fingerprint, severity, source, details, ... };
//   create: the drafts that become new open findings (rule 3);
//   update: [{ id, draft }] — the open findings whose message and details are refreshed (rule 1);
//   autoClose: the ids of the open findings that become auto_closed (rule 4).
//   Anything not listed is left as it is (rule 2).
import { describe, expect, test } from 'vitest';
import { reconcileFindings } from './findings-reconcile.ts';

const CODE = 'company.missing-invoice-data';
const COMPANY = '0193a2c4-9001-7a1b-8c9d-0e1f2a3b4c31'; // the key of the company check is the company id (Agent notes)

function draft(fingerprint: string, missingFields: string[], checkCode = CODE) {
  return { checkCode, fingerprint, severity: 'warning' as const, source: 'rule' as const, entityType: 'company', entityId: COMPANY, period: null, details: { missingFields } };
}
function stored(id: string, status: 'open' | 'resolved' | 'dismissed' | 'auto_closed', fingerprint = COMPANY, checkCode = CODE) {
  return { id, checkCode, fingerprint, status };
}

const F1 = '0193a2c4-a001-7a1b-8c9d-0e1f2a3b4c41';
const F2 = '0193a2c4-a002-7a1b-8c9d-0e1f2a3b4c42';
const F3 = '0193a2c4-a003-7a1b-8c9d-0e1f2a3b4c43';

describe('reconcileFindings (ADR-010)', () => {
  test('правило 1 (К3): the key returned and an open finding: the same finding is updated, no new one', () => {
    const d = draft(COMPANY, ['postalCode']);
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F1, 'open')], drafts: [d] });
    expect(r.create).toEqual([]); // ADR-010 правило 1: "нова не прави"
    expect(r.update).toEqual([{ id: F1, draft: d }]); // К3: "същото id" with the new text
    expect(r.autoClose).toEqual([]);
  });

  test('правило 2 (К6): the key returned and a dismissed finding: nothing, it stays dismissed', () => {
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F1, 'dismissed')], drafts: [draft(COMPANY, ['city'])] });
    expect(r).toEqual({ create: [], update: [], autoClose: [] }); // ADR-010 правило 2; К6 "предупреждението не се връща"
  });

  test('правило 3: the key returned and no finding: a new open finding', () => {
    const d = draft(COMPANY, ['city', 'postalCode']);
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [], drafts: [d] });
    expect(r).toEqual({ create: [d], update: [], autoClose: [] }); // ADR-010 правило 3; К1
  });

  test('правило 3 (К7): the key returned and only an auto_closed finding: a new open finding, the old one is not touched', () => {
    const d = draft(COMPANY, ['city']);
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F1, 'auto_closed')], drafts: [d] });
    expect(r).toEqual({ create: [d], update: [], autoClose: [] }); // К7: "нова отворена находка ..., а старата остава auto_closed"
  });

  test('правило 3: the key returned and only a resolved finding: a new open finding', () => {
    const d = draft(COMPANY, ['city']);
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F1, 'resolved'), stored(F2, 'auto_closed')], drafts: [d] });
    expect(r).toEqual({ create: [d], update: [], autoClose: [] }); // ADR-010 правило 3: "само решени и затворени"
  });

  test('правило 2 wins over правило 3: a dismissed finding next to older closed ones stays dismissed', () => {
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F1, 'auto_closed'), stored(F2, 'dismissed')], drafts: [draft(COMPANY, ['city'])] });
    expect(r).toEqual({ create: [], update: [], autoClose: [] }); // ADR-010 правило 2
  });

  test('правило 4 (К4): an open finding of a check that ran, its key not returned: auto_closed', () => {
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F1, 'open')], drafts: [] });
    expect(r).toEqual({ create: [], update: [], autoClose: [F1] }); // ADR-010 правило 4; К4 "статус auto_closed"
  });

  test('правило 4: an open finding of a check that did not run is not closed', () => {
    const r = reconcileFindings({ ranCheckCodes: ['doc.duplicate'], existing: [stored(F1, 'open')], drafts: [] });
    expect(r).toEqual({ create: [], update: [], autoClose: [] }); // ADR-010 правило 4: "на проверка, която е минала"
  });

  test('правило 4: a dismissed finding whose key is not returned stays dismissed', () => {
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F1, 'dismissed')], drafts: [] });
    expect(r).toEqual({ create: [], update: [], autoClose: [] }); // only open findings are auto_closed
  });

  test('S11: doc.duplicate D1:D2 dismissed; D2 edited and the checks run again: it stays dismissed; D1:D3 is a new finding', () => {
    // ADR-010 "Пример (S11)": invoice 0000000456 from А1 twice, documents D1 and D2.
    const D1 = '0193a2c4-b001-7a1b-8c9d-0e1f2a3b4c51';
    const D2 = '0193a2c4-b002-7a1b-8c9d-0e1f2a3b4c52';
    const D3 = '0193a2c4-b003-7a1b-8c9d-0e1f2a3b4c53';
    const dismissed = stored(F1, 'dismissed', `${D1}:${D2}`, 'doc.duplicate');
    const again = reconcileFindings({ ranCheckCodes: ['doc.duplicate'], existing: [dismissed], drafts: [draft(`${D1}:${D2}`, [], 'doc.duplicate')] });
    expect(again).toEqual({ create: [], update: [], autoClose: [] }); // S11: "находката остава отхвърлена и не се връща"
    const third = draft(`${D1}:${D3}`, [], 'doc.duplicate');
    const withD3 = reconcileFindings({ ranCheckCodes: ['doc.duplicate'], existing: [dismissed], drafts: [draft(`${D1}:${D2}`, [], 'doc.duplicate'), third] });
    expect(withD3).toEqual({ create: [third], update: [], autoClose: [] }); // S11: "ключът D1:D3 е нов и находката е нова"
  });

  test('keys of different checks do not mix: the same fingerprint under another code is another finding', () => {
    const d = draft(COMPANY, ['city']);
    const r = reconcileFindings({ ranCheckCodes: [CODE], existing: [stored(F3, 'dismissed', COMPANY, 'doc.other-check')], drafts: [d] });
    expect(r).toEqual({ create: [d], update: [], autoClose: [] }); // ADR-003 §18: the key is (company, code, fingerprint)
  });
});
