import { useRef } from 'react';
import { Combobox, type ComboboxOption } from '../../components/combobox';
import { FormField } from '../../components/form-field';
import { formatUnitPrice } from '../../helpers/money';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import { searchActiveProducts, type Product } from '../../services/products';

interface ProductPickerProps {
  readonly companyId: string;
  /** The label of the field in the form that uses it, e.g. „Продукт или услуга“. */
  readonly label: string;
  /** What the line sells, as typed or taken from a product. */
  readonly text: string;
  readonly onTextChange: (text: string) => void;
  /** A suggestion chosen: the line takes its name, unit and price. */
  readonly onPick: (product: Product) => void;
  /** The name of the field in that form (the `path` of an error from the api). */
  readonly name?: string;
  /** The error of the field. */
  readonly error?: string | undefined;
  /** The picker is in a row of a table of fields whose head names it (FormField `labelInHead`). */
  readonly labelInHead?: boolean | undefined;
}

// One line of the list: „Обучение · час · 60,00 €“, with no code (INV-226 К9, К11).
function optionOf(product: Product): ComboboxOption {
  const name = { name: product.name, unit: unitShortName(product.unitCode) };
  return {
    value: product.id,
    label:
      product.defaultUnitPrice === null
        ? t('products.suggestion', name)
        : t('products.suggestionWithPrice', { ...name, price: formatUnitPrice(product.defaultUnitPrice) }),
  };
}

// What a line of „Нова фактура“ sells (INV-226 К9–К11, in place of the choice of INV-224 К10): free text, with the
// active products of the company that match it offered under it (the server searches by code or name; a stopped one
// is not offered). A suggestion chosen fills the line; nothing chosen, the line keeps the text and becomes a product
// when the invoice is issued. No window: what the list says under the suggestions is all.
export function ProductPicker({ companyId, label, text, onTextChange, onPick, name = 'product', error, labelInHead }: ProductPickerProps) {
  // The products of the last search, by id: the list gives back only the id of the chosen one.
  const found = useRef(new Map<string, Product>());

  async function search(query: string, signal?: AbortSignal): Promise<readonly ComboboxOption[]> {
    const items = await searchActiveProducts(companyId, query, signal);
    found.current = new Map(items.map((item) => [item.id, item]));
    return items.map(optionOf);
  }

  return (
    <FormField name={name} label={label} error={error} labelInHead={labelInHead}>
      <Combobox
        value={null}
        text={text}
        onTextChange={onTextChange}
        onChange={(option) => {
          const product = option === null ? undefined : found.current.get(option.value);
          if (product !== undefined) onPick(product);
        }}
        search={search}
        hint={t('products.suggestionHint')}
        placeholder={t('products.linePlaceholder')}
      />
    </FormField>
  );
}
