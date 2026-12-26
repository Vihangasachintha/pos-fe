import { DOCUMENT } from '@angular/common';
import { afterNextRender, Component, computed, effect, inject, Injector, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi, classificationVisible, moneyDisplay, PriceInput, Product, ProductWrite } from './catalogue';
import { CatalogueChoice } from './catalogue-choice';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';

const textFields = [
  'product_name_english', 'product_name_sinhala', 'product_name_tamil', 'sku', 'barcode',
  'description_english', 'description_sinhala', 'description_tamil',
] as const;
const prices = ['unit_selling_price', 'offer_rate', 'minimum_stock_quantity'] as const;
const pickers = [
  { key: 'category_id', flag: 'category', kind: 'categories' },
  { key: 'brand_id', flag: 'brand', kind: 'brands' },
  { key: 'supplier_id', flag: 'preferred_supplier', kind: 'suppliers' },
] as const;
const strings = [...textFields, ...prices, ...pickers.map(field => field.key)] as const;
const required = ['sku', 'unit_selling_price', 'unit_of_measure'] as const;
// Match the catalogue contract before asking for a quote on a partially typed value.
const validListPrice = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;
const validOfferRate = /^((0|[1-9][0-9]?)(\.[0-9]{1,4})?|100(\.0{1,4})?)$/;
type EditorKey = typeof strings[number] | 'unit_of_measure' | 'product_status';
type Values = { [K in EditorKey]: NonNullable<Product[K]> };
const defaults: Values = {
  product_name_english: '', product_name_sinhala: '', product_name_tamil: '', sku: '', barcode: '',
  description_english: '', description_sinhala: '', description_tamil: '',
  unit_selling_price: '', offer_rate: '0', minimum_stock_quantity: '0',
  category_id: '', brand_id: '', supplier_id: '', unit_of_measure: 'piece', product_status: 'inactive',
};
const keys = Object.keys(defaults) as EditorKey[];

function productValues(product: Product | null): Values {
  return Object.fromEntries(keys.map(key => [key, product?.[key] ?? defaults[key]])) as Values;
}

@Component({
  selector: 'superpos-product-editor',
  imports: [ReactiveFormsModule, RouterLink, CatalogueChoice, AdministrationFeedback, LoadingSkeleton],
  templateUrl: './product-editor.html',
})
export class ProductEditor {
  private readonly api = inject(CatalogueApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
  protected readonly money = moneyDisplay;
  protected readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly saved = signal<Product | null>(null);
  protected readonly form = new FormGroup(Object.fromEntries(keys.map(key =>
    [key, new FormControl(defaults[key], { nonNullable: true })])) as { [K in EditorKey]: FormControl<Values[K]> });
  protected readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly quoteList = computed(() => this.configuration.show('unit_selling_price')
    ? (this.values().unit_selling_price ?? '').trim() : undefined);
  private readonly quoteOffer = computed(() => this.configuration.show('offer_rate')
    ? (this.values().offer_rate ?? '').trim() : undefined);
  protected readonly names = textFields.slice(0, 3);
  protected readonly codes = ['sku', 'barcode'] as const;
  protected readonly descriptions = ['description_english', 'description_sinhala', 'description_tamil'] as const;
  protected readonly prices = prices;
  protected readonly pickers = pickers;
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly notice = signal(false);
  protected readonly failure = signal<AdministrationError | null>(null);
  protected readonly loadingError = signal<AdministrationError | null>(null);
  protected readonly previewError = signal<AdministrationError | null>(null);
  protected readonly previewLoading = signal(false);
  protected readonly preview = signal<string | undefined>(undefined);
  protected readonly image = signal<string | undefined>(undefined);
  protected readonly imageName = signal('');
  protected readonly imageReading = signal(false);
  protected readonly supplierName = signal('');
  private imageSequence = 0;
  protected readonly canCreate = computed(() => required.every(key => this.configuration.show(key)) &&
    this.names.some(key => this.configuration.show(key)));
  protected readonly changed = computed(() => {
    const current = this.saved();
    const baseline = productValues(current);
    const values = this.values();
    return keys.filter(key => this.shown(key) &&
      ((!current && required.some(requiredKey => requiredKey === key)) || values[key] !== baseline[key]));
  });

  constructor() {
    this.notice.set(history.state?.productSaved === true);
    effect(() => {
      if (this.configuration.ready() && this.id && !this.saved() && !this.loading() && !this.loadingError()) {
        void this.load();
      }
    });
    effect(onCleanup => {
      const list = this.quoteList();
      const offer = this.quoteOffer();
      this.previewError.set(null);
      this.preview.set(undefined);
      this.previewLoading.set(false);
      if (!this.configuration.ready() || !this.configuration.show('unit_billing_price') ||
          (this.id && !this.saved()) || (!this.id && list === undefined) ||
          (list !== undefined && !validListPrice.test(list)) ||
          (offer !== undefined && !validOfferRate.test(offer))) return;

      const change: PriceInput = {};
      if (this.id) change.product_id = this.id;
      if (list !== undefined) change.unit_selling_price = list;
      if (offer !== undefined) change.offer_rate = offer;
      let current = true;
      const timeout = setTimeout(async () => {
        this.previewLoading.set(true);
        try {
          const quote = await this.api.previewPrice(change);
          if (current) this.preview.set(quote.unit_billing_price);
        } catch (error: unknown) {
          if (current) this.previewError.set(administrationError(error));
        } finally {
          if (current) this.previewLoading.set(false);
        }
      }, 180);
      onCleanup(() => { current = false; clearTimeout(timeout); });
    });
  }

  protected shown(key: EditorKey): boolean {
    const picker = pickers.find(field => field.key === key);
    if (!picker) return this.configuration.show(key);
    if (!this.configuration.show(picker.flag)) return false;
    if (picker.kind === 'suppliers') return this.configuration.show('company_name') || this.configuration.show('supplier_name');
    return classificationVisible(this.configuration, picker.kind);
  }

  protected currentLabel(key: typeof pickers[number]['key']): string {
    const item = this.saved();
    if (key === 'category_id') return this.api.translated(item?.category_labels);
    if (key === 'brand_id') return this.api.translated(item?.brand_labels) || item?.brand_name || '';
    return this.supplierName();
  }

  protected inputChanged(): void {
    if (this.failure()?.code !== 'stale_revision') this.failure.set(null);
    this.notice.set(false);
  }

  protected async load(rebase = false): Promise<void> {
    if (!this.id || this.loading()) return;
    const draft = this.form.getRawValue();
    const changed = this.changed();
    this.loading.set(true);
    this.loadingError.set(null);
    try {
      const product = await this.api.product(this.id);
      this.saved.set(product);
      const updated = productValues(product);
      if (rebase) {
        Object.assign(updated, Object.fromEntries(changed.filter(key => key !== 'unit_of_measure' || !product.unit_locked)
          .map(key => [key, draft[key]])));
      }
      this.form.setValue(updated);
      this.failure.set(null);
      this.supplierName.set('');
      if (product.supplier_id && this.shown('supplier_id')) {
        const label = await this.api.supplierName(product.supplier_id);
        this.supplierName.set(label);
      }
    } catch (error: unknown) {
      this.loadingError.set(administrationError(error));
    } finally {
      this.loading.set(false);
    }
  }

  protected setChoice(key: typeof pickers[number]['key'], value: string): void {
    this.form.controls[key].setValue(value);
    this.inputChanged();
  }

  protected async selectImage(input: HTMLInputElement): Promise<void> {
    const sequence = ++this.imageSequence;
    this.inputChanged();
    const file = input.files?.[0];
    if (!file) {
      this.imageReading.set(false);
      return;
    }
    if (file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(file.type)) {
      this.showFailure({ code: 'invalid_field', field: 'product_image', request_id: '' });
      input.value = '';
      this.imageReading.set(false);
      return;
    }
    this.imageReading.set(true);
    try {
      const buffer = new Uint8Array(await file.arrayBuffer());
      let value = '';
      for (let offset = 0; offset < buffer.length; offset += 8192) {
        value += String.fromCharCode(...buffer.subarray(offset, offset + 8192));
      }
      if (sequence !== this.imageSequence) return;
      this.image.set(btoa(value));
      this.imageName.set(file.name);
    } catch {
      if (sequence === this.imageSequence) this.showFailure({ code: 'invalid_field', field: 'product_image', request_id: '' });
    } finally {
      if (sequence === this.imageSequence) this.imageReading.set(false);
    }
  }

  protected removeImage(input: HTMLInputElement): void {
    this.imageSequence++;
    input.value = '';
    this.imageReading.set(false);
    this.image.set(this.saved()?.image_url ? '' : undefined);
    this.imageName.set('');
    this.inputChanged();
  }

  protected async save(): Promise<void> {
    if (this.busy() || this.imageReading() || this.failure()?.code === 'stale_revision') return;
    const current = this.saved();
    if (this.id ? !current : !this.canCreate()) return;
    const values = this.form.getRawValue();
    const editing = this.changed();
    const image = this.configuration.show('product_image') ? this.image() : undefined;
    if (!editing.length && image === undefined) return;
    const change = Object.fromEntries(editing.map(key => [key, values[key].trim()])) as Omit<ProductWrite, 'revision'>;
    if (image !== undefined) change.product_image = image;
    if (!current) {
      const field = required.find(key => !change[key]);
      const hasName = this.names.some(key => !!change[key]);
      if (field || !hasName) {
        this.showFailure({ code: 'invalid_field', field: field ?? 'product_name', request_id: '' });
        return;
      }
    }
    this.busy.set(true);
    this.failure.set(null);
    this.notice.set(false);
    try {
      if (!current) {
        const product = await this.api.createProduct({
          ...change, sku: values.sku.trim(), unit_of_measure: values.unit_of_measure,
          unit_selling_price: values.unit_selling_price.trim(),
        });
        await this.router.navigate(['/products', product.id, 'edit'], { replaceUrl: true, state: { productSaved: true } });
        return;
      }
      const product = await this.api.updateProduct(current.id, { ...change, revision: current.revision });
      this.saved.set(product);
      this.form.setValue(productValues(product));
      this.image.set(undefined);
      this.imageName.set('');
      this.notice.set(true);
    } catch (error: unknown) {
      this.showFailure(administrationError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected invalid(key: string): boolean {
    return this.failure()?.field === key || (this.failure()?.field === 'product_name' && this.names.some(name => key === name));
  }

  private showFailure(failure: AdministrationError): void {
    this.failure.set(failure);
    afterNextRender(() => {
      const field = failure.field === 'product_name' ? this.names.find(key => this.shown(key)) : failure.field;
      (field ? this.document.getElementById('product-' + field) : null)?.focus();
    }, { injector: this.injector });
  }
}
