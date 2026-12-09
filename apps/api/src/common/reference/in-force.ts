// "In force on a day" for a row of a reference table (ADR-006 §2, §3): the version is not corrected and the day is
// between valid_from and valid_to (an empty valid_to: no end). `day` is the placeholder of the day in the query ('$2');
// the one place that says it, for every query that picks a version by a date.
export function inForceOn(day: string): string {
  return `superseded_by_id is null and valid_from <= ${day}::date and (valid_to is null or valid_to >= ${day}::date)`;
}
