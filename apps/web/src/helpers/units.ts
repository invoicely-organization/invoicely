import { UNITS, type UnitCode } from '@invoicely/shared';

/** The short name of a unit as the screens and the documents show it (ADR-003 §5): "H87" is „бр.“, "HUR" „час“. */
export function unitShortName(code: UnitCode): string {
  return UNITS.find((unit) => unit.code === code)?.shortName ?? code;
}
