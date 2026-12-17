import { type ExpenseSeverity, type ExpenseSnapshot, expenseProblems } from './expense.ts';

// Where the fields of an expense are on the pages of its file (the spec „Сканирането“: the place of a field is a
// rectangle in pixels of the image of the page). The drawer marks the field in hand there, and puts a label with what
// the AI read at every flagged field. The places come from a model, so none is trusted: one that runs out of its page
// is cut to it, and one that cannot be shown (off the page, without a size, on a page the expense does not have) is
// no place at all: the field then shows the whole page, as a field the scan gave no place of.

// A page of the expense: its number in the file and the size of its image.
export interface ExpensePageSize {
  readonly pageNumber: number;
  readonly width: number;
  readonly height: number;
}

export interface ExpensePlace {
  readonly field: string;
  // The page of the file, and the rectangle in whole pixels of its image, inside it.
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  // What the AI read there; null: it could not read it.
  readonly read: string | null;
  // The field carries the label „AI: …“ in this tone; null: no label (nothing is flagged on it, or a person changed it).
  readonly severity: ExpenseSeverity | null;
}

// A place smaller than this in pixels cannot be seen or clicked.
const SMALLEST = 2;

const LINE_FIELD = /^line-\d+-/;

export function expensePlaces(snapshot: ExpenseSnapshot, pages: readonly ExpensePageSize[]): ExpensePlace[] {
  // While the scan runs the form is empty: the places the scan before it gave are of fields that are not there.
  if (snapshot.status === 'scanning') return [];
  // Labels stand only while the expense is checked; the places stay for a confirmed one too.
  const problems = snapshot.status === 'awaiting_confirmation' ? expenseProblems(snapshot) : [];
  const places: ExpensePlace[] = [];
  for (const [field, source] of Object.entries(snapshot.fieldSources)) {
    const box = source.box ?? null;
    if (box === null) continue;
    const changed = source.changed === true;
    // A line by rate is known by its place in the list, and a line added or removed moves the others: the place the
    // scan gave is no longer the place of this line.
    if (changed && LINE_FIELD.test(field)) continue;
    const page = pages.find((one) => one.pageNumber === box.page);
    if (page === undefined) continue;
    if (![box.x, box.y, box.width, box.height].every(Number.isFinite)) continue;
    const within = (value: number, most: number): number => Math.round(Math.min(Math.max(value, 0), most));
    const left = within(Math.min(box.x, box.x + box.width), page.width);
    const right = within(Math.max(box.x, box.x + box.width), page.width);
    const top = within(Math.min(box.y, box.y + box.height), page.height);
    const bottom = within(Math.max(box.y, box.y + box.height), page.height);
    if (right - left < SMALLEST || bottom - top < SMALLEST) continue;
    const own = changed ? [] : problems.filter((problem) => problem.field === field);
    places.push({
      field,
      page: page.pageNumber,
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
      read: source.scanned ?? null,
      severity: own.some((problem) => problem.severity === 'error') ? 'error' : own.length > 0 ? 'warning' : null,
    });
  }
  return places.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
}
