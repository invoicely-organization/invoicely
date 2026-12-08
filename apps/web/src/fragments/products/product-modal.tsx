import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/modal';
import { useReturnFocus } from '../../components/use-return-focus';
import { t } from '../../i18n/t';
import type { Product } from '../../services/products';
import { ProductForm } from './product-form';

export interface ProductModalProps {
  readonly companyId: string;
  /** The product to change; without it the dialog adds a new one. */
  readonly product?: Product | undefined;
  /** The name a new product starts with (the text typed in the choice of a product). */
  readonly initialName?: string | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The product as the api answered it, after „Запиши“. */
  readonly onSaved?: ((product: Product) => void) | undefined;
}

// The dialog „Нов продукт или услуга“ (INV-224 К4, К8, К12; the approved sketch), over the page that opened it: the
// list „Продукти и услуги“ or a form with the choice of a product. The same dialog changes a product. „Откажи“, Esc and
// the cross close it without a save and the focus goes back to the button that opened it; the form is made anew at every
// opening. Its file is asked at the first opening,
// not with the screen (ADR-001 §15).
export function ProductModal({ companyId, product, initialName, open, onOpenChange, onSaved }: ProductModalProps) {
  const returnFocus = useReturnFocus(open);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} onCloseAutoFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>{t(product === undefined ? 'products.newTitle' : 'products.editTitle')}</DialogTitle>
        </DialogHeader>
        <ProductForm
          key={product?.id ?? 'new'}
          companyId={companyId}
          product={product}
          initialName={initialName}
          onDone={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      </DialogContent>
    </Dialog>
  );
}
