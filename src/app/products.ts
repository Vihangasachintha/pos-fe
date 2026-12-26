import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi, classificationVisible, moneyDisplay, Product, ProductPage, ProductQuery, quantityDisplay } from './catalogue';
import { CatalogueChoice } from './catalogue-choice';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { createSearchInput } from './search-input';

const productColumns = ['product_image', 'product_name', 'sku', 'barcode', 'category', 'brand',
  'unit_selling_price', 'unit_billing_price', 'available_stock', 'stock_status', 'product_status'] as const;
const searchKeys = ['product_name', 'sku', 'barcode'] as const;
const detailKeys = ['product_id', 'product_name', 'sku', 'barcode', 'category', 'brand', 'unit_of_measure',
  'unit_selling_price', 'offer_rate', 'unit_billing_price', 'available_stock', 'stock_status',
  'nearest_expiry_date', 'product_status', 'preferred_supplier'] as const;
const descriptionKeys = ['description_english', 'description_sinhala', 'description_tamil'] as const;
type Field = typeof productColumns[number] | typeof detailKeys[number] | typeof descriptionKeys[number];

@Component({
  selector: 'superpos-products',
  imports: [RouterLink, AdministrationFeedback, CatalogueChoice, LoadingSkeleton],
  templateUrl: './products.html',
  styles: `
    .product-dialog {
      position: fixed;
      inset: 0;
      inline-size: 100%;
      block-size: 100%;
      max-inline-size: none;
      max-block-size: none;
      margin: 0;
      padding: clamp(0.75rem, 2vw, 1.5rem);
      border: 0;
      background: transparent;
      overscroll-behavior: contain;
    }
    .product-dialog[open] { display: grid; align-items: safe center; }
    .product-detail-summary {
      display: flex;
      flex-wrap: wrap;
      align-items: start;
      gap: 1rem;
    }
    .product-detail-summary .product-photo { inline-size: min(100%, 9rem); margin: 0; }
    .product-detail-fields {
      flex: 1 1 26rem;
      min-inline-size: 0;
      margin: 0;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
    }
    .product-detail-descriptions {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
      margin-block: 1rem 0;
    }
    .product-detail-actions { margin-block-start: 1rem; }
  `,
})
export class Products {
  protected readonly api = inject(CatalogueApi);
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
  protected readonly columns = computed(() => productColumns.filter(key => this.configuration.show(key)));
  protected readonly details = computed(() => detailKeys.filter(key => this.configuration.show(key)));
  protected readonly descriptions = computed(() => descriptionKeys.filter(key => this.configuration.show(key)));
  protected readonly searchKeys = computed(() => searchKeys.filter(key => this.configuration.show(key)));
  protected readonly categoryFilter = computed(() => this.configuration.show('category') && classificationVisible(this.configuration, 'categories'));
  protected readonly brandFilter = computed(() => this.configuration.show('brand') && classificationVisible(this.configuration, 'brands'));
  protected readonly filter = signal<ProductQuery>({});
  protected readonly searchInput = createSearchInput(value => this.filterBy('q', value));
  protected readonly page = signal<ProductPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly cursorStack = signal<(string | undefined)[]>([undefined]);
  protected readonly detailId = signal('');
  protected readonly detail = signal<Product | null>(null);
  protected readonly detailError = signal<AdministrationError | null>(null);
  protected readonly supplierName = signal('');
  private readonly refresh = signal(0);
  private readonly refreshDetail = signal(0);

  constructor() {
    let lastRevision: string | undefined;
    effect(onCleanup => {
      const revision = this.configuration.fields()?.revision;
      if (!this.configuration.ready() || !revision) return;
      if (lastRevision && lastRevision !== revision) {
        this.searchInput.reset();
        this.filter.update(query => ({
          ...query, q: undefined,
          category_id: this.categoryFilter() ? query.category_id : undefined,
          brand_id: this.brandFilter() ? query.brand_id : undefined,
          status: this.configuration.show('product_status') ? query.status : undefined,
          stock_status: this.configuration.show('stock_status') ? query.stock_status : undefined,
        }));
        this.cursorStack.set([undefined]);
      }
      lastRevision = revision;
      const cursor = this.cursorStack().at(-1);
      const query = Object.fromEntries(Object.entries({ ...this.filter(), cursor }).filter(([, value]) => !!value));
      this.refresh();
      let current = true;
      this.loading.set(true);
      this.error.set(null);
      onCleanup(() => { current = false; });
      void this.api.products(query).then(page => {
        if (current) this.page.set(page);
      }).catch((error: unknown) => {
        if (current) this.error.set(administrationError(error));
      }).finally(() => {
        if (current) this.loading.set(false);
      });
    });

    effect(onCleanup => {
      this.refreshDetail();
      this.configuration.fields()?.revision;
      const id = this.detailId();
      if (!id) return;
      let current = true;
      this.detail.set(null);
      this.supplierName.set('');
      this.detailError.set(null);
      void this.api.product(id).then(async item => {
        if (!current) return;
        this.detail.set(item);
        if (item.supplier_id) {
          const name = await this.api.supplierName(item.supplier_id);
          if (current) this.supplierName.set(name);
        }
      }).catch(error => { if (current) this.detailError.set(administrationError(error)); });
      onCleanup(() => { current = false; });
    });
  }

  protected filterBy(key: keyof ProductQuery, value: string): void {
    this.cursorStack.set([undefined]);
    this.filter.update(filters => ({ ...filters, [key]: value || undefined }));
  }

  protected navigate(forward: boolean): void {
    const cursor = this.page()?.next_cursor;
    if (forward && cursor) this.cursorStack.update(values => [...values, cursor]);
    if (!forward && this.cursorStack().length > 1) this.cursorStack.update(values => values.slice(0, -1));
  }

  protected retry(details = false): void {
    (details ? this.refreshDetail : this.refresh).update(value => value + 1);
  }

  protected showDetail(dialog: HTMLDialogElement, id: string): void {
    this.detailId.set(id);
    dialog.showModal();
  }

  protected value(item: Product, key: Field): string {
    const fallback = this.labels().unavailableValue;
    switch (key) {
      case 'product_id': return item.id;
      case 'product_image': return fallback;
      case 'product_name': return this.api.translated(item.product_name) || fallback;
      case 'category': return this.api.translated(item.category_labels) || fallback;
      case 'brand': return this.api.translated(item.brand_labels) || item.brand_name || fallback;
      case 'preferred_supplier': return this.supplierName() || fallback;
      case 'unit_selling_price':
      case 'unit_billing_price': return moneyDisplay(item[key]);
      case 'product_status':
      case 'stock_status':
      case 'unit_of_measure': {
        const code = item[key];
        return code ? this.labels()[code] : fallback;
      }
      case 'available_stock':
        return item.available_stock === undefined ? fallback : quantityDisplay(item.available_stock);
      default: return item[key] || fallback;
    }
  }
}
