import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlertIcon } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { createProductSchema, DEFAULT_UNIT_CODE, type CreateProductInput, type NewProduct } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { applyApiErrors, type ApiFieldError } from '../../components/apply-api-errors';
import { Button } from '../../components/button';
import { CurrencySelect } from '../../components/currency-select';
import { DecimalInput } from '../../components/decimal-input';
import { DetailsSummary, SummaryValue } from '../../components/details-summary';
import { DialogActions } from '../../components/dialog-actions';
import { FormErrorSummary } from '../../components/form-error-summary';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { Label } from '../../components/label';
import { Segmented } from '../../components/segmented';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { formatTimeSofia } from '../../helpers/date';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import { createProduct, updateProduct } from '../../services/generated';
import { refreshProducts, useNextProductCode, type Product, type ProductKind } from '../../services/products';
import { useIntent } from '../../services/use-intent';
import { productConflictOf, type ProductConflict } from './product-conflict';
import { changesOf, createBodyOf, DETAIL_FIELDS, filledValues, newProductValues, valuesOf, withMyChanges, type DetailField } from './product-values';
import { UnitSelect } from './unit-select';

const KINDS: readonly { readonly value: ProductKind; readonly label: string }[] = [
  { value: 'service', label: t('products.kind.service') },
  { value: 'goods', label: t('products.kind.goods') },
];

interface ProductFormProps {
  readonly companyId: string;
  /** The product to change; without it the form adds a new one. */
  readonly product?: Product | undefined;
  /** The name a new product starts with: what was typed in the choice of a product. */
  readonly initialName?: string | undefined;
  /** Closes the dialog. */
  readonly onDone: () => void;
  readonly onSaved?: ((product: Product) => void) | undefined;
}

// The form of „Нов продукт или услуга“ and of the change of one (the approved sketch): „Име“, and under it „Цена без
// ДДС“ with its „Валута“ (the euro until another is chosen: a line takes the price only in a document of that
// currency), and the rest collapsed in one line with its defaults („вид услуга · код 3 · мярка час“; the code is the
// next one of the api). „Промени вид, код, мярка“ opens the kind, the code, the unit and, for goods, the code by КН;
// the unit follows the kind until it is chosen by hand. The values are checked by the schema of the
// contract (createProductSchema), the same as the api's. A new product is one POST with one Idempotency-Key per intent;
// a change sends only the changed fields with the version that was opened. A change of a
// colleague meanwhile is said in a line over „Запиши“: what I typed stays, the rest is his, and the next „Запиши“
// writes over the new version.
export function ProductForm({ companyId, product, initialName = '', onDone, onSaved }: ProductFormProps) {
  const queryClient = useQueryClient();
  const isNew = product === undefined;
  const [base, setBase] = useState(product);
  const form = useForm<CreateProductInput, unknown, NewProduct>({
    resolver: zodResolver(createProductSchema),
    defaultValues: product === undefined ? newProductValues(initialName) : valuesOf(product),
  });
  const { control, formState, handleSubmit, register, setValue, watch } = form;
  const values = filledValues(watch());
  const intent = useIntent(values);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [focusOn, setFocusOn] = useState<DetailField | null>(null);
  const [conflict, setConflict] = useState<ProductConflict | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  // The unit goes by the kind until the user chooses one; a product with another unit has had it chosen.
  const unitByHand = useRef(product !== undefined && product.unitCode !== DEFAULT_UNIT_CODE[product.kind]);
  // A text in „Цена без ДДС“ that is not a number gives the form no price: it must stop the save, not be dropped.
  const priceIsNumber = useRef(true);

  // The code of a new product is the next one of the api, until the user types another.
  const nextCode = useNextProductCode(companyId, isNew);
  const [codeTyped, setCodeTyped] = useState(false);
  useEffect(() => {
    if (nextCode.code !== undefined && !codeTyped) setValue('code', nextCode.code);
  }, [nextCode.code, codeTyped, setValue]);

  // After the details are drawn, so the field is on the page.
  useEffect(() => {
    if (focusOn === null) return;
    form.setFocus(focusOn);
    setFocusOn(null);
  }, [focusOn, form]);

  function openDetailsAt(paths: readonly string[]): void {
    const first = DETAIL_FIELDS.find((field) => paths.includes(field));
    if (first === undefined) return;
    setDetailsOpen(true);
    setFocusOn(first);
  }

  function setKind(kind: ProductKind): void {
    setValue('kind', kind);
    if (!unitByHand.current) setValue('unitCode', DEFAULT_UNIT_CODE[kind]);
    if (kind === 'service') {
      setValue('cn8Code', '');
      form.clearErrors('cn8Code');
    }
  }

  function showError(error: unknown): void {
    const fields: readonly ApiFieldError[] =
      error instanceof ApiError && error.code === 'PRODUCT_CODE_EXISTS'
        ? [{ path: 'code', code: error.code, message: error.message }]
        : error instanceof ApiError
          ? error.fields
          : [];
    if (fields.length === 0) {
      form.setError('root.save', { type: 'api', message: error instanceof ApiError ? error.message : t('form.actionFailed') });
      return;
    }
    applyApiErrors(form, fields);
    openDetailsAt(fields.map((field) => field.path));
  }

  async function add(data: NewProduct): Promise<void> {
    const created = await createProduct(companyId, createBodyOf(data), { 'Idempotency-Key': intent.key });
    intent.complete();
    await refreshProducts(queryClient, companyId);
    toast(t('products.added', { name: created.name }));
    onSaved?.(created);
    onDone();
  }

  async function change(from: Product, data: NewProduct): Promise<void> {
    const changed = changesOf(from, data);
    if (Object.keys(changed).length === 0) return onDone();
    try {
      const next = await updateProduct(companyId, from.id, { ...changed, version: from.version });
      await refreshProducts(queryClient, companyId);
      toast(t('products.saved', { name: next.name }));
      onSaved?.(next);
      onDone();
    } catch (error) {
      const theirs = productConflictOf(error);
      if (theirs === null) throw error;
      form.reset(withMyChanges(valuesOf(from), values, valuesOf(theirs.current)));
      setBase(theirs.current);
      setConflict(theirs);
      void refreshProducts(queryClient, companyId);
    }
  }

  const save = handleSubmit(
    async (data) => {
      if (inFlight.current) return;
      if (!priceIsNumber.current) {
        // The field shows its message once it is left; then the focus is back on it.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        form.setFocus('defaultUnitPrice');
        return;
      }
      inFlight.current = true;
      setPending(true);
      try {
        await (base === undefined ? add(data) : change(base, data));
      } catch (error) {
        showError(error);
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    (errors) => openDetailsAt(Object.keys(errors)),
  );

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void save(event)}>
      <FormErrorSummary errors={formState.errors} />
      <div className="flex flex-col gap-4">
        <div>
          <FormField name="name" label={t('products.name')} error={formState.errors.name?.message}>
            <Input type="text" autoComplete="off" {...register('name')} />
          </FormField>
        </div>
        {/* The price and its currency side by side, under the name, on a phone too. */}
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Controller
              control={control}
              name="defaultUnitPrice"
              render={({ field, fieldState }) => (
                <FormField name="defaultUnitPrice" label={t('products.price')} hint={t('products.optional')} error={fieldState.error?.message}>
                  <DecimalInput
                    ref={field.ref}
                    value={field.value === undefined || field.value === '' ? null : field.value}
                    onChange={(price) => field.onChange(price ?? '')}
                    onBlur={field.onBlur}
                    onTextValidity={(valid) => {
                      priceIsNumber.current = valid;
                    }}
                  />
                </FormField>
              )}
            />
          </div>
          <div className="w-24 shrink-0">
            <Controller
              control={control}
              name="priceCurrency"
              render={({ field, fieldState }) => (
                <FormField name="priceCurrency" label={t('products.priceCurrency')} error={fieldState.error?.message}>
                  <CurrencySelect value={values.priceCurrency} onChange={field.onChange} onBlur={field.onBlur} />
                </FormField>
              )}
            />
          </div>
        </div>
      </div>
      {detailsOpen ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label asChild>
              <span>{t('products.kindLabel')}</span>
            </Label>
            <div>
              <Segmented label={t('products.kindLabel')} options={KINDS} value={values.kind} onValueChange={setKind} className="bg-muted" />
            </div>
          </div>
          <div className="grid items-start gap-4 md:grid-cols-2">
            <FormField name="code" label={t('products.code')} error={formState.errors.code?.message}>
              <Input type="text" autoComplete="off" {...register('code', { onChange: () => setCodeTyped(true) })} />
            </FormField>
            <Controller
              control={control}
              name="unitCode"
              render={({ field, fieldState }) => (
                <FormField name="unitCode" label={t('products.unit')} error={fieldState.error?.message}>
                  <UnitSelect
                    value={values.unitCode}
                    onChange={(unit) => {
                      unitByHand.current = true;
                      field.onChange(unit);
                    }}
                    onBlur={field.onBlur}
                  />
                </FormField>
              )}
            />
          </div>
          {values.kind === 'goods' && (
            <div className="md:max-w-sm">
              <FormField name="cn8Code" label={t('products.cn8')} hint={t('products.optional')} error={formState.errors.cn8Code?.message}>
                <Input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={t('products.cn8Placeholder')}
                  className="font-mono tabular-nums"
                  {...register('cn8Code')}
                />
              </FormField>
            </div>
          )}
          <div>
            <Button type="button" variant="link" size="inline" onClick={() => setDetailsOpen(false)}>
              {t('products.hideDetails')}
            </Button>
          </div>
        </>
      ) : (
        <DetailsSummary
          label={t('products.details')}
          parts={[
            <SummaryValue key="kind" label={t('products.summary.kind')} value={t(`products.kindInLine.${values.kind}`)} />,
            <SummaryValue key="code" label={t('products.summary.code')} value={values.code === '' ? t('products.codeLoading') : values.code} />,
            <SummaryValue key="unit" label={t('products.summary.unit')} value={unitShortName(values.unitCode)} />,
          ]}
          changeLabel={t('products.changeDetails')}
          onChange={() => setDetailsOpen(true)}
        />
      )}
      {conflict !== null && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>
              {conflict.who !== null && conflict.at !== null
                ? t('products.changedBy', { who: conflict.who, time: formatTimeSofia(conflict.at) })
                : t('products.changedMeanwhile')}
            </p>
          </AlertDescription>
        </Alert>
      )}
      <DialogActions actionLabel={t('products.save')} pending={pending} disabled={nextCode.loading && !codeTyped} onCancel={onDone} />
    </form>
  );
}
