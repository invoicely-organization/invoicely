import { lazyModal } from '../../components/lazy-modal';
import { t } from '../../i18n/t';
import type { ProductModalProps } from './product-modal';

// The dialog of a product with its form, asked at the first opening (ADR-001 §15).
export const LazyProductModal = lazyModal<ProductModalProps>(
  () => import('./product-modal').then((m) => m.ProductModal),
  () => t('products.notOpened'),
);
