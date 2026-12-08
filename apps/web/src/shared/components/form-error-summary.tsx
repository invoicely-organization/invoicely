import type { MouseEvent } from 'react';
import type { FieldErrors, FieldValues } from 'react-hook-form';
import { CircleAlertIcon } from 'lucide-react';
import { fieldId } from './form-field';
import { t } from '../../i18n/t';

interface SummaryItem {
  /** The name of the field, or null for an error without a field. */
  readonly path: string | null;
  readonly message: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

// The errors of react-hook-form are a tree like the values; a leaf has `type` (and usually `message`).
function collect(node: unknown, path: readonly string[], out: SummaryItem[]): void {
  if (!isRecord(node)) return;
  if (typeof node['type'] === 'string') {
    const message = node['message'];
    if (typeof message === 'string' && message !== '') {
      out.push({ path: path.includes('root') ? null : path.join('.'), message });
    }
    return;
  }
  for (const [key, child] of Object.entries(node)) {
    if (key !== 'ref') collect(child, [...path, key], out);
  }
}

function focusField(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const el = document.getElementById(id);
  if (el === null) return;
  event.preventDefault();
  el.focus();
  el.scrollIntoView({ block: 'center' });
}

// The errors at the top of the form, with a link to each wrong field; read by a screen reader (ADR-001 §11, §16).
export function FormErrorSummary<T extends FieldValues>(props: { readonly errors: FieldErrors<T> }) {
  const items: SummaryItem[] = [];
  collect(props.errors, [], items);
  if (items.length === 0) return null;
  const withoutField = items.filter((i) => i.path === null);
  const withField = items.filter((i) => i.path !== null);
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-xl bg-destructive-soft px-4.5 py-3.5 text-base">
      <p className="flex items-center gap-2 font-semibold text-destructive">
        <CircleAlertIcon className="size-4" aria-hidden="true" />
        {t('form.errorCount', { n: items.length })}
      </p>
      {withoutField.map((i) => (
        <p key={`form-${i.message}`}>{i.message}</p>
      ))}
      {withField.length > 0 && (
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {withField.map((i) => {
            const id = fieldId(i.path ?? '');
            return (
              <li key={i.path}>
                <a
                  href={`#${id}`}
                  onClick={(e) => focusField(e, id)}
                  className="rounded-xs text-destructive underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-destructive-soft"
                >
                  {i.message}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
