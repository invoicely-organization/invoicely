import { Injectable } from '@nestjs/common';
import {
  COUNTERPARTY_TYPES,
  type DocumentDirection,
  type NewProduct,
  type NextProductCode,
  PRODUCTS_PAGE_SIZE,
  type Product,
  type ProductChanges,
  type Currency,
  type ProductPrice,
  type VatTreatment,
  createProductSchema,
  productCodeExistsMessage,
  EURO,
  searchTermsOf,
} from '@invoicely/shared';
import { convertedUnitPrice } from '@invoicely/domain/money';
import { defaultTreatment, isVatRegisteredOn } from '@invoicely/domain/vat';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { afterIdOfCursor, validationFailedOf } from '../../common/validation/index.js';
import { companiesQueries } from '../companies/index.js';
import { FxService } from '../fx/index.js';
import { listExpenseTreatments, listSalesTreatments, type SalesTreatmentsFilter } from './documents.queries.js';
import * as repository from './documents.repository.js';

// The texts of 404 and of 409 VERSION_CONFLICT, the ones the mocks of the contract answer with.
const PRODUCT_NOT_FOUND_MESSAGE = 'Няма такъв продукт';
const PRODUCT_VERSION_CONFLICT_MESSAGE = 'Някой друг е сменил продукта. Отвори го наново.';

function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: PRODUCT_NOT_FOUND_MESSAGE });
}

// The company has a product with the code.
function codeExists(code: string): AppError {
  return new AppError({ code: 'PRODUCT_CODE_EXISTS', status: 409, message: productCodeExistsMessage(code) });
}

// The stored product with the changes of a PATCH, as a body for `createProductSchema`, which then holds the rules
// between the fields (the comment of `updateProductSchema`): a service takes no code by the Combined
// Nomenclature but "00000000" and always gets it; a service that becomes goods without a new code does not keep
// "00000000". A field that is not sent stays; the unit stays too when the kind changes.
function productAfterChanges(stored: Product, changes: ProductChanges): Record<string, unknown> {
  const kind = changes.kind ?? stored.kind;
  const keptCn8Code = kind === 'service' || stored.kind === 'service' ? null : stored.cn8Code;
  const cn8Code = changes.cn8Code === undefined ? keptCn8Code : changes.cn8Code;
  const defaultUnitPrice = changes.defaultUnitPrice === undefined ? stored.defaultUnitPrice : changes.defaultUnitPrice;
  return {
    code: changes.code ?? stored.code,
    name: changes.name ?? stored.name,
    kind,
    unitCode: changes.unitCode ?? stored.unitCode,
    isActive: changes.isActive ?? stored.isActive,
    priceCurrency: changes.priceCurrency ?? stored.priceCurrency,
    ...(cn8Code === null ? {} : { cn8Code }),
    ...(defaultUnitPrice === null ? {} : { defaultUnitPrice }),
  };
}

// The products of a company: the only writer of products (ADR-0004). Each
// scenario is one transaction of the company; every write first waits for the one before it on the same
// company, so one code stays once. The rules of the fields are those of the contract, the same the mocks of the
// web use.
@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly rates: FxService,
  ) {}

  // The products „Издай“ keeps of the lines typed with no product (ProductToSave of packages/domain), in the transaction
  // of the document: the product the company has with that name, else a new one with the next code, its name, its unit
  // and its kind, with no price: the price and its currency are typed in „Продукти и услуги“. The id of each, in the
  // order of `products`.
  async keepByName(tx: CompanyTx, products: readonly Pick<NewProduct, 'name' | 'unitCode' | 'kind'>[]): Promise<string[]> {
    if (products.length === 0) return [];
    await repository.lockProducts(tx);
    const at = this.clock.now();
    const ids: string[] = [];
    for (const product of products) {
      const kept = await repository.findProductByName(tx, product.name);
      if (kept !== null) {
        ids.push(kept.id);
        continue;
      }
      const id = uuidV7(at.getTime());
      const parsed = createProductSchema.parse({ ...product, code: await repository.nextProductCode(tx) });
      await repository.insertProduct(tx, { id, at, product: parsed });
      ids.push(id);
    }
    return ids;
  }

  // GET /companies/{companyId}/products: by code, 100 a page; `q` by `searchTermsOf` in the code and the name,
  // as `productMatches`; `active=true` gives only the active ones.
  async listProducts(
    user: AuthUser,
    companyId: string,
    query: { q?: string | undefined; active?: 'true' | undefined; cursor?: string | undefined },
  ): Promise<{ items: Product[]; nextCursor: string | null }> {
    const afterId = afterIdOfCursor(query.cursor);
    const terms = searchTermsOf(query.q ?? '');
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const rows = await repository.listProducts(tx, { terms, activeOnly: query.active === 'true', afterId, limit: PRODUCTS_PAGE_SIZE + 1 });
      const items = rows.slice(0, PRODUCTS_PAGE_SIZE);
      const last = items.at(-1);
      return { items, nextCursor: rows.length > PRODUCTS_PAGE_SIZE && last !== undefined ? last.id : null };
    });
  }

  // GET /companies/{companyId}/products/next-code.
  async nextProductCode(user: AuthUser, companyId: string): Promise<NextProductCode> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => ({ code: await repository.nextProductCode(tx) }));
  }

  async getProduct(user: AuthUser, companyId: string, id: string): Promise<Product> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const product = await repository.findProduct(tx, id);
      if (product === null) throw notFound();
      return product;
    });
  }

  // GET /companies/{companyId}/products/{productId}/price?currency=&date=: the price of the product in the currency of a
  // document, turned through the euro by the rates of the ECB for the date of its tax event (module fx, ADR-0006), with
  // the rounding of convertedUnitPrice. The rates are loaded first, outside the transaction, as for the sums of a
  // document; without a published rate the price is not given and the answer names the currency without it.
  async getProductPrice(user: AuthUser, companyId: string, id: string, query: { currency: Currency; date: string }): Promise<ProductPrice> {
    const product = await this.getProduct(user, companyId, id);
    const answer = (unitPrice: string | null, rates: ProductPrice['rates'], missingRate: Currency | null): ProductPrice => ({
      unitPrice,
      currency: query.currency,
      productPrice: product.defaultUnitPrice,
      productCurrency: product.priceCurrency,
      rates,
      missingRate,
    });
    const price = product.defaultUnitPrice;
    if (price === null || product.priceCurrency === query.currency) return answer(price, [], null);
    const currencies = [product.priceCurrency, query.currency].filter((c) => c !== EURO);
    for (const currency of currencies) await this.rates.refresh(currency, query.date);
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const rates: ProductPrice['rates'][number][] = [];
      for (const currency of currencies) {
        const rate = await this.rates.rateOn(tx, currency, query.date);
        if (rate === null) return answer(null, rates, currency);
        rates.push({ currency, rate: rate.rate, rateDate: rate.date });
      }
      const rateOf = (currency: Currency): string | null => rates.find((r) => r.currency === currency)?.rate ?? null;
      return answer(convertedUnitPrice(price, rateOf(product.priceCurrency), rateOf(query.currency)), rates, null);
    });
  }

  // POST /companies/{companyId}/products with Idempotency-Key; a code the company has is 409.
  async createProduct(user: AuthUser, companyId: string, input: NewProduct, key: string): Promise<unknown> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action: `POST /companies/${companyId}/products`, body: input, companyId, at }, 201, async () => {
        await repository.lockProducts(tx);
        if (await repository.codeTaken(tx, input.code, null)) throw codeExists(input.code);
        const id = uuidV7(at.getTime());
        await repository.insertProduct(tx, { id, at, product: input });
        const product = await repository.findProduct(tx, id);
        if (product === null) throw notFound();
        return product;
      }),
    );
  }

  // PATCH /companies/{companyId}/products/{productId} with the version the user saw: another version is
  // 409 VERSION_CONFLICT with the product as it is now. The rules between the fields are checked on the product
  // after the change (`productAfterChanges`); `isActive` false stops the product.
  async updateProduct(user: AuthUser, companyId: string, id: string, changes: ProductChanges): Promise<Product> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      await repository.lockProducts(tx);
      const before = await repository.findProduct(tx, id);
      if (before === null) throw notFound();
      if (before.version !== changes.version) {
        throw new AppError({
          code: 'VERSION_CONFLICT',
          status: 409,
          message: PRODUCT_VERSION_CONFLICT_MESSAGE,
          details: { current: before },
        });
      }
      const after = productAfterChanges(before, changes);
      const parsed = createProductSchema.safeParse(after);
      if (!parsed.success) throw validationFailedOf(createProductSchema, parsed.error, after);
      if (await repository.codeTaken(tx, parsed.data.code, id)) throw codeExists(parsed.data.code);
      if (!(await repository.updateProduct(tx, { id, version: changes.version, at, product: parsed.data }))) throw notFound();
      const product = await repository.findProduct(tx, id);
      if (product === null) throw notFound();
      return product;
    });
  }

  // GET /companies/{companyId}/vat-treatments: the treatments a document of this kind may carry on this date
  // for this company, by whether it is registered for VAT that day; the guard checked the access. `startsFor` is the
  // rule of packages/domain for what a new line starts with, so the web asks no rule of its own.
  // With `direction` expense: the five treatments of a line by rate of an expense, the same for every kind; none of
  // them starts a line of a sale.
  async listVatTreatments(
    user: AuthUser,
    companyId: string,
    query: Pick<SalesTreatmentsFilter, 'documentKind' | 'date'> & { readonly direction?: DocumentDirection | undefined },
  ): Promise<{ items: VatTreatment[]; nextCursor: null }> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const registration = await companiesQueries.vatRegistration(tx);
      if (registration === null) throw new Error('documents: the company of the transaction is not there');
      const ofExpense = query.direction === 'expense';
      const versions = ofExpense
        ? (await listExpenseTreatments(tx, query.date)).map((v) => ({ ...v, basisKind: null }))
        : await listSalesTreatments(tx, { documentKind: query.documentKind, date: query.date, vatRegistered: isVatRegisteredOn(registration, query.date) });
      return {
        items: versions.map((v) => ({
          id: v.id,
          code: v.code,
          title: v.title,
          vatRateBp: v.rateBp,
          legalBasis: v.legalBasis,
          basisKind: v.basisKind,
          freeBasis: v.basisKind !== null && v.legalBasis === null,
          requiresVatNumber: v.requiresVatNumber,
          viesKind: v.viesKind,
          vatCategory: v.vatCategory,
          exemptionReasonCode: v.exemptionReasonCode,
          counterpartyTypes: [...v.counterpartyTypes],
          startsFor: ofExpense ? [] : COUNTERPARTY_TYPES.filter((type) => defaultTreatment(versions, type)?.id === v.id),
        })),
        nextCursor: null,
      };
    });
  }
}
