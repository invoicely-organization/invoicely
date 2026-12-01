import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The outlines of the theme (theme.css, inset-shadow-line, -line-strong, -line-pressed, -line-brand) are sizes of the
// inset shadow: without them tailwind-merge takes their names for colours and drops one of two classes that go together,
// as the outline of the chosen hot KPI tile, inset-shadow-line-pressed with its colour inset-shadow-primary-foreground.
const twMerge = extendTailwindMerge({
  extend: { theme: { 'inset-shadow': ['line', 'line-strong', 'line-pressed', 'line-brand'] } },
});

// shadcn's class helper: joins the classes and lets a later Tailwind class win over an earlier one.
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
