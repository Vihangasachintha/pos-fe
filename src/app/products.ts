import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi, classificationVisible, moneyDisplay, Product, ProductPage, ProductQuery } from './catalogue';
import { CatalogueChoice } from './catalogue-choice';
import { Preferences } from './preferences';

const productColumns = ['product_image', 'product_name', 'sku', 'barcode', 'category', 'brand',
  'unit_selling_price', 'unit_billing_price', 'available_stock', 'stock_status', 'product_status'] as const;
const searchKeys = ['product_name', 'sku', 'barcode'] as const;
const detailKeys = ['product_id', 'product_name', 'sku', 'barcode', 'category', 'brand', 'unit_of_measure',
  'unit_selling_price', 'offer_rate', 'unit_billing_price', 'available_stock', 'stock_status',
  'nearest_expiry_date', 'product_status', 'preferred_supplier', 'description_english', 'description_sinhala', 'description_tamil'] as const;
type Field = typeof productColumns[number] | typeof detailKeys[number];

@Component({
  selector: 'superpos-products',
  imports: [RouterLink, AdministrationFeedback, CatalogueChoice],
  templateUrl: './products.html',
})
export class Products {
  protected readonly api = inject(CatalogueApi);
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
  protected readonly columns = computed(() => productColumns.filter(key => this.configuration.show(key)));
  protected readonly details = computed(() => detailKeys.filter(key => this.configuration.show(key)));
  protected readonly searchKeys = computed(() => searchKeys.filter(key => this.configuration.show(key)));
  protected readonly categoryFilter = computed(() => this.configuration.show('category') && classificationVisible(this.configuration, 'categories'));
  protected readonly brandFilter = computed(() => this.configuration.show('brand') && classificationVisible(this.configuration, 'brands'));
  protected readonly filter = signal<ProductQuery>({});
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
      const timer = setTimeout(async () => {
        try {
          const page = await this.api.products(query);
          if (current) this.page.set(page);
        } catch (error: unknown) {
          if (current) this.error.set(administrationError(error));
        } finally {
          if (current) this.loading.set(false);
        }
      }, 160);
      onCleanup(() => { current = false; clearTimeout(timer); });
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

  protected search(value: string, event?: Event): void {
    if (event instanceof InputEvent && event.isComposing) return;
    this.filterBy('q', value);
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
        return item.available_stock === undefined ? fallback : item.available_stock.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
      default: return item[key] || fallback;
    }
  }
}
