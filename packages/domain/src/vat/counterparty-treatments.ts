import type { CounterpartyType } from '@invoicely/shared';

// The VAT of a line by the counterparty of the document: which treatments a line may carry for which kind of
// counterparty, what a line starts with, what a change of the counterparty does to the lines, and what stops „Издай“.
// For which kinds of counterparty a treatment is and whether it asks for the VAT number of the counterparty are
// columns of the reference table `vat_treatments`; what a line starts with is a rule, kept here.

// A treatment as these rules read it: a row of `vat_treatments` the document may carry.
export interface CounterpartyTreatment {
  readonly id: string;
  readonly code: string;
  readonly counterpartyTypes: readonly CounterpartyType[];
  readonly requiresVatNumber: boolean;
}

// Before a counterparty is chosen the lines are those of a sale to a company of Bulgaria.
const NO_COUNTERPARTY: CounterpartyType = 'bg_company';

// What a line starts with for a company abroad: the place of a service to a business is where the client is (ЗДДС
// чл. 21, ал. 2), so the tax is not charged here. Every other line starts with the first treatment offered: 20%.
const STARTS_WITH: Readonly<Partial<Record<CounterpartyType, string>>> = {
  eu_company: 'sale_eu_services',
  non_eu_company: 'sale_non_eu_services',
};

// The treatments the choice of the VAT of a line shows for this kind of counterparty, in the order they came.
export function treatmentsFor<T extends CounterpartyTreatment>(treatments: readonly T[], type: CounterpartyType | null): T[] {
  return treatments.filter((treatment) => treatment.counterpartyTypes.includes(type ?? NO_COUNTERPARTY));
}

// The treatment a new line starts with for this kind of counterparty; undefined when the document may carry none for
// it. A company that is not registered for VAT has one treatment, and every line starts with it.
export function defaultTreatment<T extends CounterpartyTreatment>(treatments: readonly T[], type: CounterpartyType | null): T | undefined {
  const offered = treatmentsFor(treatments, type);
  const code = STARTS_WITH[type ?? NO_COUNTERPARTY];
  return offered.find((treatment) => treatment.code === code) ?? offered[0];
}

// A line as the change of the counterparty reads it: `untouched` is a line as it was added, with nothing written in it.
export interface TreatmentLine {
  readonly vatTreatmentId: string;
  readonly untouched: boolean;
}

// The treatment of each line after the counterparty becomes one of this kind: an untouched line takes the one a line
// starts with, and so does a written line whose treatment is not for the new counterparty; every other line keeps its
// own. A written line with a treatment that is not among `treatments` (the document may not carry it at all) keeps it
// too: that one is refused, not moved.
export function lineTreatmentsFor(lines: readonly TreatmentLine[], treatments: readonly CounterpartyTreatment[], type: CounterpartyType | null): string[] {
  const known = new Set(treatments.map((treatment) => treatment.id));
  const offered = new Set(treatmentsFor(treatments, type).map((treatment) => treatment.id));
  const start = defaultTreatment(treatments, type)?.id;
  return lines.map((line) =>
    start !== undefined && (line.untouched || (known.has(line.vatTreatmentId) && !offered.has(line.vatTreatmentId))) ? start : line.vatTreatmentId,
  );
}

// What the VAT of a line has against the counterparty: the treatment asks for a VAT number the counterparty does not
// have (an intra-community supply, a reverse charge), or it is not for this kind of counterparty.
export type TreatmentProblemCode = 'VAT_NUMBER_REQUIRED' | 'NOT_FOR_COUNTERPARTY';
export interface TreatmentProblem<T extends CounterpartyTreatment = CounterpartyTreatment> {
  // The place of the line, from 0.
  readonly line: number;
  readonly code: TreatmentProblemCode;
  readonly treatment: T;
}

// What stops „Издай“ in the VAT of the lines, in the order of the lines; empty when nothing does. `vatTreatmentIds`
// are the treatments of the lines in their order. A treatment the document may not carry at all is refused elsewhere.
export function treatmentProblems<T extends CounterpartyTreatment>(
  vatTreatmentIds: readonly string[],
  treatments: readonly T[],
  counterparty: { readonly type: CounterpartyType; readonly vatNumber: string | null },
): TreatmentProblem<T>[] {
  const byId = new Map(treatments.map((treatment) => [treatment.id, treatment]));
  const hasVatNumber = (counterparty.vatNumber ?? '').trim() !== '';
  const problems: TreatmentProblem<T>[] = [];
  vatTreatmentIds.forEach((id, line) => {
    const treatment = byId.get(id);
    if (treatment === undefined) return;
    if (!treatment.counterpartyTypes.includes(counterparty.type)) problems.push({ line, code: 'NOT_FOR_COUNTERPARTY', treatment });
    else if (treatment.requiresVatNumber && !hasVatNumber) problems.push({ line, code: 'VAT_NUMBER_REQUIRED', treatment });
  });
  return problems;
}
