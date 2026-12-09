import { useRef, useState } from 'react';
import { Combobox, type ComboboxOption } from '../../components/combobox';
import { FormField } from '../../components/form-field';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import { searchActiveProducts, type Product } from '../../services/products';
import { LazyProductModal } from './lazy-product-modal';

interface ProductPickerProps {
  readonly companyId: string;
  /** The label of the field in the form that uses it, e.g. „Продукт или услуга“. */
  readonly label: string;
  /** The chosen product whole: the line takes its name, unit and price from it. */
  readonly value: Product | null;
  readonly onChange: (value: Product | null) => void;
  /** The name of the field in that form (the `path` of an error from the api). */
  readonly name?: string;
  /** The error of the field. */
  readonly error?: string | undefined;
  /** The picker is in a row of a table of fields whose head names it (FormField `labelInHead`). */
  readonly labelInHead?: boolean | undefined;
}

// One line of the list: „1 · Консултантски услуги · час“.
function optionOf(product: Product): ComboboxOption {
  return { value: product.id, label: t('products.pickerOption', { code: product.code, name: product.name, unit: unitShortName(product.unitCode) }) };
}

// The choice of a product or a service (INV-224 К10), for the lines of „Нова фактура“ and every later form: a field
// that searches the active products of the company by code or name (the server searches; a stopped one is not
// offered), chosen with the arrows and Enter. With no results „Добави нов“ opens the dialog „Нов продукт или услуга“
// with the typed text as the name, and the product saved there is the chosen one.
export function ProductPicker({ companyId, label, value, onChange, name = 'product', error, labelInHead }: ProductPickerProps) {
  // The products of the last search, by id: the list gives back only the id of the chosen one.
  const found = useRef(new Map<string, Product>());
  // The text typed when „Добави нов“ was pressed; null while the dialog is closed.
  const [adding, setAdding] = useState<string | null>(null);

  async function search(query: string, signal?: AbortSignal): Promise<readonly ComboboxOption[]> {
    const items = await searchActiveProducts(companyId, query, signal);
    found.current = new Map(items.map((item) => [item.id, item]));
    return items.map(optionOf);
  }

  return (
    <>
      <FormField name={name} label={label} error={error} labelInHead={labelInHead}>
        <Combobox
          value={value === null ? null : optionOf(value)}
          onChange={(option) => onChange(option === null ? null : (found.current.get(option.value) ?? null))}
          search={search}
          onAddNew={setAdding}
        />
      </FormField>
      <LazyProductModal
        companyId={companyId}
        initialName={adding ?? ''}
        open={adding !== null}
        onOpenChange={(open) => {
          if (!open) setAdding(null);
        }}
        onSaved={onChange}
      />
    </>
  );
}
