import type { FindingStatus } from '@invoicely/db/checks';

// The four rules of ADR-010 "Стабилният ключ на находката": what a run of the checks does with the stored findings of a
// company and a period. Pure: the service reads `existing`, calls this and writes the result.
//   1. the key is returned and there is an open finding: its message and details are refreshed, no new one;
//   2. the key is returned and there is a dismissed finding: nothing, it stays dismissed;
//   3. the key is returned and there is no finding, or only resolved and closed ones: a new open finding;
//   4. an open finding of a check that ran, whose key is not returned: auto_closed.
// The key is the code of the check plus `fingerprint`.

export interface FindingKey {
  readonly checkCode: string;
  readonly fingerprint: string;
}

export interface StoredFinding extends FindingKey {
  readonly id: string;
  readonly status: FindingStatus;
}

export interface Reconciliation<Draft> {
  // The drafts that become new open findings (правило 3).
  readonly create: Draft[];
  // The open findings whose message and details are refreshed (правило 1).
  readonly update: { readonly id: string; readonly draft: Draft }[];
  // The ids of the open findings that become auto_closed (правило 4).
  readonly autoClose: string[];
}

function keyOf(finding: FindingKey): string {
  return JSON.stringify([finding.checkCode, finding.fingerprint]);
}

export function reconcileFindings<Draft extends FindingKey>(run: {
  // The codes of the checks that ran in this execution.
  readonly ranCheckCodes: readonly string[];
  readonly existing: readonly StoredFinding[];
  readonly drafts: readonly Draft[];
}): Reconciliation<Draft> {
  const storedByKey = new Map<string, StoredFinding[]>();
  for (const finding of run.existing) {
    const key = keyOf(finding);
    storedByKey.set(key, [...(storedByKey.get(key) ?? []), finding]);
  }

  const result: Reconciliation<Draft> = { create: [], update: [], autoClose: [] };
  const returned = new Set<string>();
  for (const draft of run.drafts) {
    const key = keyOf(draft);
    // A check returns a key once; a second draft of the same key is the same problem.
    if (returned.has(key)) continue;
    returned.add(key);
    const stored = storedByKey.get(key) ?? [];
    const open = stored.find((f) => f.status === 'open');
    if (open !== undefined) result.update.push({ id: open.id, draft });
    else if (!stored.some((f) => f.status === 'dismissed')) result.create.push(draft);
  }

  const ran = new Set(run.ranCheckCodes);
  for (const finding of run.existing) {
    if (finding.status === 'open' && ran.has(finding.checkCode) && !returned.has(keyOf(finding))) {
      result.autoClose.push(finding.id);
    }
  }
  return result;
}
