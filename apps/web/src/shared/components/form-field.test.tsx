// @vitest-environment jsdom
// INV-111 К8: FormField puts the label, the field, the hint and the error together; the error is tied to the field with
// aria-describedby (ADR-001 §16).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/shared/components/index.ts exports `FormField` with the props `name: string` (the name of the field in
//   the form, e.g. "lines.0.quantity"), `label: string`, `hint?: string`, `error?: string` and one element as
//   `children`: the field. FormField gives the field its `id` (the label points to it), `aria-invalid` and
//   `aria-describedby`, as Radix Slot does.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Input } from '../ui/input';
import { FormField } from './index';

afterEach(cleanup);

describe('К8: FormField with an error', () => {
  test('К8: the error is under the field, the field has aria-invalid and aria-describedby points to the error', () => {
    render(
      <FormField name="counterpartyEik" label="ЕИК на контрагента" hint="9 или 13 цифри" error="Задължително поле">
        <Input />
      </FormField>,
    );
    const input = screen.getByLabelText('ЕИК на контрагента'); // "Какво правим": етикет и поле
    const error = screen.getByText('Задължително поле'); // "Какво правим", FormField: „Задължително поле“

    expect(input.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // К8: текстът ѝ е под полето
    expect(input.getAttribute('aria-invalid')).toBe('true'); // К8: полето е с aria-invalid
    expect(error.id).not.toBe('');
    const describedBy = (input.getAttribute('aria-describedby') ?? '').split(/\s+/);
    expect(describedBy).toContain(error.id); // К8: aria-describedby сочи грешката
  });

  test('К8: without an error the field is not marked invalid and shows no error text', () => {
    render(
      <FormField name="counterpartyEik" label="ЕИК на контрагента" hint="9 или 13 цифри">
        <Input />
      </FormField>,
    );
    const input = screen.getByLabelText('ЕИК на контрагента');
    expect(input.getAttribute('aria-invalid') ?? 'false').toBe('false'); // К8, the other side: no error, no aria-invalid
    expect(screen.queryByText('Задължително поле')).toBeNull();
    expect(screen.getByText('9 или 13 цифри')).toBeTruthy(); // "Какво правим": подсказка
  });
});
