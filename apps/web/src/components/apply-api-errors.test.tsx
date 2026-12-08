// @vitest-environment jsdom
// INV-111 К9: applyApiErrors puts the field errors of the API (`details.fields`, ADR-001 §11) under their fields,
// focuses the first wrong field, and FormErrorSummary sums them up at the top of the form with a link to each field.
// "Какво правим": "Има 2 грешки във формата"; FormErrorSummary "чете се от екранен четец" (ADR-001 §16).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/components/index.ts exports `applyApiErrors`, `FormErrorSummary`, `FormField` and
//   `DecimalInput`.
// - `applyApiErrors(form, fields)`: `form` is what react-hook-form's useForm() returns; `fields` is a list of
//   `{ path: string; message: string; code?: string }` (the `details.fields` of the API; `path` is the name of the field
//   in the form, ADR-001 §11). An error with an empty `path` has no field ("грешка без поле").
// - `<FormErrorSummary errors={form.formState.errors} />` is placed at the top of the form; it links to each wrong field
//   with `href="#<id of the field>"` and shows an error without a field itself.
// - FormField (see form-field.test.tsx) takes `name`, `label`, `error` and the field as its child.
// - DecimalInput takes the spread `field` of <Controller>, including `ref`, and the props FormField gives it.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { Controller, useFieldArray, useForm, type UseFormReturn } from 'react-hook-form';
import { afterEach, describe, expect, test } from 'vitest';
import { Button } from './button';
import { Input } from './input';
import { applyApiErrors } from './apply-api-errors';
import { DecimalInput } from './decimal-input';
import { FormErrorSummary } from './form-error-summary';
import { FormField } from './form-field';

afterEach(cleanup);

interface InvoiceForm {
  number: string;
  lines: { quantity: string | null }[];
}

function InvoiceHarness(props: { readonly onForm: (form: UseFormReturn<InvoiceForm>) => void }) {
  const form = useForm<InvoiceForm>({
    defaultValues: { number: '0000000417', lines: [{ quantity: '0' }, { quantity: '12.5' }] },
  });
  const { onForm } = props;
  useEffect(() => {
    onForm(form);
  }, [form, onForm]);
  return (
    <form noValidate>
      <FormErrorSummary errors={form.formState.errors} />
      <Controller
        control={form.control}
        name="number"
        render={({ field, fieldState }) => (
          <FormField name="number" label="Номер на фактурата" {...(fieldState.error?.message === undefined ? {} : { error: fieldState.error.message })}>
            <Input {...field} />
          </FormField>
        )}
      />
      {[0, 1].map((i) => (
        <Controller
          key={i}
          control={form.control}
          name={`lines.${i}.quantity`}
          render={({ field, fieldState }) => (
            <FormField
              name={`lines.${i}.quantity`}
              label={`Количество, ред ${i + 1}`}
              {...(fieldState.error?.message === undefined ? {} : { error: fieldState.error.message })}
            >
              <DecimalInput {...field} />
            </FormField>
          )}
        />
      ))}
    </form>
  );
}

function setup() {
  let current: UseFormReturn<InvoiceForm> | undefined;
  render(<InvoiceHarness onForm={(f) => (current = f)} />);
  if (current === undefined) throw new Error('the harness gave no form');
  const form = current;
  return {
    form,
    apply: async (fields: { path: string; message: string }[]) => {
      await act(async () => {
        applyApiErrors(form, fields);
      });
    },
  };
}

const describedBy = (el: HTMLElement) => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('К9: applyApiErrors and FormErrorSummary', () => {
  test('К9: the error of "lines.0.quantity" is under the quantity of the first line, and the focus is there', async () => {
    const { apply } = setup();
    // К9: applyApiErrors получи [{ path: "lines.0.quantity", message: "Количеството е по-голямо от 0" }]
    await apply([{ path: 'lines.0.quantity', message: 'Количеството е по-голямо от 0' }]);

    const quantity = screen.getByLabelText('Количество, ред 1');
    const errors = screen.getAllByText('Количеството е по-голямо от 0');
    const underField = errors.find((e) => e.id !== '' && describedBy(quantity).includes(e.id));
    expect(underField).toBeDefined(); // К9: грешката е под количеството на първия ред
    if (underField !== undefined) expect(before(quantity, underField)).toBe(true);
    expect(quantity.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Количество, ред 2').getAttribute('aria-invalid') ?? 'false').toBe('false');
    await waitFor(() => expect(document.activeElement).toBe(quantity)); // К9: фокусът е там
  });

  test('К9: FormErrorSummary shows "Има 1 грешка във формата" with a link to the field', async () => {
    const { apply } = setup();
    await apply([{ path: 'lines.0.quantity', message: 'Количеството е по-голямо от 0' }]);

    const quantity = screen.getByLabelText('Количество, ред 1');
    const summary = screen.getByText('Има 1 грешка във формата'); // К9
    expect(before(summary, screen.getByLabelText('Номер на фактурата'))).toBe(true); // "горе във формата"
    expect(quantity.id).not.toBe('');
    const links = screen.getAllByRole('link').filter((a) => a.getAttribute('href') === `#${quantity.id}`);
    expect(links).toHaveLength(1); // К9: с връзка към полето
  });

  test('К9: two errors give "Има 2 грешки във формата" and focus the first wrong field', async () => {
    const { apply } = setup();
    await apply([
      { path: 'number', message: 'Номерът трябва да е от 10 цифри' },
      { path: 'lines.1.quantity', message: 'Количеството е по-голямо от 0' },
    ]);
    expect(screen.getByText('Има 2 грешки във формата')).toBeTruthy(); // "Какво правим", FormErrorSummary
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Номер на фактурата'))); // "фокусира първото грешно"
    const number = screen.getByLabelText('Номер на фактурата');
    const line2 = screen.getByLabelText('Количество, ред 2');
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(`#${number.id}`);
    expect(hrefs).toContain(`#${line2.id}`);
  });

  test('К9: an error without a field is shown at the top of the form', async () => {
    const { apply } = setup();
    await apply([{ path: '', message: 'Октомври 2026 е заключен' }]);
    const message = screen.getByText('Октомври 2026 е заключен'); // К9: грешка без поле се показва горе във формата
    expect(before(message, screen.getByLabelText('Номер на фактурата'))).toBe(true);
  });
});

describe('К12: the summary of the errors is read by a screen reader', () => {
  test('К12: FormErrorSummary is in a live region (role "alert" or aria-live)', async () => {
    const { apply } = setup();
    await apply([{ path: 'lines.0.quantity', message: 'Количеството е по-голямо от 0' }]);
    const summary = screen.getByText('Има 1 грешка във формата');
    const live = summary.closest('[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"]');
    expect(live).not.toBeNull(); // "Какво правим": FormErrorSummary ... чете се от екранен четец; ADR-001 §16
  });
});

// INV-192 К1 (review warning on INV-111, apply-api-errors.ts:20): a field that is registered in the form but has no
// value yet (a new line added without `quantity`, no defaultValue) is still a field of the form. The API error for it
// goes under that field and the focus goes there (INV-111 К9; ADR-001 §11 "`path` е името на полето във формата"),
// not to the top as an error without a field.
interface NewLineForm {
  number: string;
  lines: { productName: string; quantity?: string | null }[];
}

function NewLineHarness(props: {
  readonly onForm: (form: UseFormReturn<NewLineForm>) => void;
  readonly lines?: NewLineForm['lines'];
}) {
  const form = useForm<NewLineForm>({
    defaultValues: { number: '0000000418', lines: props.lines ?? [{ productName: 'Монтаж на климатик', quantity: '1' }] },
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const { onForm } = props;
  useEffect(() => {
    onForm(form);
  }, [form, onForm]);
  return (
    <form noValidate>
      <FormErrorSummary errors={form.formState.errors} />
      <Controller
        control={form.control}
        name="number"
        render={({ field, fieldState }) => (
          <FormField name="number" label="Номер на фактурата" {...(fieldState.error?.message === undefined ? {} : { error: fieldState.error.message })}>
            <Input {...field} />
          </FormField>
        )}
      />
      {lines.fields.map((line, i) => (
        <Controller
          key={line.id}
          control={form.control}
          name={`lines.${i}.quantity`}
          render={({ field, fieldState }) => (
            <FormField
              name={`lines.${i}.quantity`}
              label={`Количество, ред ${i + 1}`}
              {...(fieldState.error?.message === undefined ? {} : { error: fieldState.error.message })}
            >
              <DecimalInput {...field} value={field.value ?? null} />
            </FormField>
          )}
        />
      ))}
      <Button type="button" onClick={() => lines.append({ productName: 'Сервизна проверка' })}>
        Добави ред
      </Button>
    </form>
  );
}

describe('К1 (INV-192): an API error for a registered field without a value goes under that field', () => {
  test('К1: a new line added without quantity gets the error of "lines.1.quantity" under its field, and the focus', async () => {
    let current: UseFormReturn<NewLineForm> | undefined;
    render(<NewLineHarness onForm={(f) => (current = f)} />);
    await act(async () => {
      screen.getByRole('button', { name: 'Добави ред' }).click(); // К1: нов ред, добавен без quantity
    });
    const quantity = screen.getByLabelText('Количество, ред 2');
    if (current === undefined) throw new Error('the harness gave no form');
    const form = current;
    await act(async () => {
      applyApiErrors(form, [{ path: 'lines.1.quantity', message: 'Количеството е задължително' }]);
    });

    const errors = screen.getAllByText('Количеството е задължително');
    const underField = errors.find((e) => e.id !== '' && describedBy(quantity).includes(e.id));
    expect(underField).toBeDefined(); // К1 (INV-111 К9): грешката е под полето
    if (underField !== undefined) expect(before(quantity, underField)).toBe(true);
    expect(quantity.getAttribute('aria-invalid')).toBe('true'); // К1: полето е грешно, не „грешка без поле“
    expect(form.getFieldState('lines.1.quantity').error?.message).toBe('Количеството е задължително'); // К1
    await waitFor(() => expect(document.activeElement).toBe(quantity)); // К1 (INV-111 К9): фокусът е там
  });

  // The line object is replaced without `quantity` (for example a product is chosen for the second line), so the key
  // `quantity` is not in form.getValues() while the field `lines.1.quantity` stays registered and on the screen.
  test('К1: a registered "lines.1.quantity" whose key is not in getValues() still gets its API error under the field, and the focus', async () => {
    let current: UseFormReturn<NewLineForm> | undefined;
    render(
      <NewLineHarness
        onForm={(f) => (current = f)}
        lines={[
          { productName: 'Монтаж на климатик', quantity: '1' },
          { productName: 'Сервизна проверка', quantity: '2' },
        ]}
      />,
    );
    if (current === undefined) throw new Error('the harness gave no form');
    const form = current;
    await act(async () => {
      form.setValue('lines.1', { productName: 'Профилактика на климатик' }); // К1: ред без quantity
    });
    const second = form.getValues().lines[1];
    expect(second === undefined ? [] : Object.keys(second)).not.toContain('quantity'); // precondition: no value, no key
    const quantity = screen.getByLabelText('Количество, ред 2'); // precondition: the field is still on the screen

    await act(async () => {
      applyApiErrors(form, [{ path: 'lines.1.quantity', message: 'Количеството е задължително' }]);
    });

    const errors = screen.getAllByText('Количеството е задължително');
    const underField = errors.find((e) => e.id !== '' && describedBy(quantity).includes(e.id));
    expect(underField).toBeDefined(); // К1 (INV-111 К9): грешката е под полето, не горе като „грешка без поле“
    if (underField !== undefined) expect(before(quantity, underField)).toBe(true);
    expect(quantity.getAttribute('aria-invalid')).toBe('true'); // К1
    expect(form.getFieldState('lines.1.quantity').error?.message).toBe('Количеството е задължително'); // К1
    await waitFor(() => expect(document.activeElement).toBe(quantity)); // К1 (INV-111 К9): фокусът е там
  });
});
