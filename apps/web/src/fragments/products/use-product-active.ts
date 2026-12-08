import { useCallback, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { updateProduct } from '../../services/generated';
import { refreshProducts, type Product } from '../../services/products';
import { productConflictOf } from './product-conflict';

async function setActive(queryClient: QueryClient, companyId: string, product: Product): Promise<void> {
  try {
    const next = await updateProduct(companyId, product.id, { version: product.version, isActive: !product.isActive });
    await refreshProducts(queryClient, companyId);
    toast(t(next.isActive ? 'products.startedToast' : 'products.stoppedToast', { name: next.name }));
  } catch (error) {
    if (productConflictOf(error) === null) {
      toast.error(error instanceof ApiError ? error.message : t('form.actionFailed'));
    } else {
      void refreshProducts(queryClient, companyId);
      toast.error(t('products.changedMeanwhile'));
    }
  }
}

// „Спри“ and „Пусни“ of a product (INV-224 К9): a stopped product stays in the list with the chip „спрян“ and is not
// offered in new lines; nothing is deleted. One PATCH with the version of the row; a second press while it runs does
// nothing. A change of a colleague meanwhile reads the list again and says the product was not stopped or started.
export function useProductActive(companyId: string): (product: Product) => void {
  const queryClient = useQueryClient();
  const running = useRef(new Set<string>());

  return useCallback(
    (product: Product) => {
      if (running.current.has(product.id)) return;
      running.current.add(product.id);
      void setActive(queryClient, companyId, product).finally(() => running.current.delete(product.id));
    },
    [queryClient, companyId],
  );
}
