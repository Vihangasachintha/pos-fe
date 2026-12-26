import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { afterNextRender, Component, computed, inject, Injector, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueChoice } from './catalogue-choice';
import { CatalogueApi } from './catalogue';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { ReceivingApi, StockCondition, StockReceiptInput, StockReceiptRowInput } from './receiving-api';
import { Session } from './session';

const timeZone = 'Asia/Colombo';
const decimal = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const quantityFields = ['received_quantity', 'unit_purchase_cost'] as const;
const lotFields = ['batch_number', 'expiry_date'] as const;
const deliveryFields = ['received_at', 'supplier_invoice_number', 'supplier_billing_date'] as const;
const entryErrors = {
  product_name: 'receiptProductRequired',
  received_quantity: 'receiptQuantityInvalid',
  unit_purchase_cost: 'receiptCostInvalid',
  batch_number: 'receiptReferenceInvalid',
  expiry_date: 'receiptDateInvalid',
  storage_location: 'receiptLocationUnavailable',
  stock_condition: 'receiptConditionInvalid',
  supplier: 'receiptSupplierRequired',
  supplier_invoice_number: 'receiptReferenceInvalid',
  supplier_billing_date: 'receiptDateInvalid',
  received_at: 'receiptArrivalInvalid',
  verification_reference: 'receiptCountRequired',
} as const;
const postingErrors = {
  expired_receipt_lot: 'expired_receipt_lot',
  duplicate_supplier_invoice: 'duplicate_supplier_invoice',
  opening_stock_exists: 'opening_stock_exists',
} as const;

type PendingReceipt = { actor: string; key: string; body: StockReceiptInput };
type ReceiptIssue = Omit<AdministrationError, 'code'> & { code: string; row_index?: number };

function text(value = '') { return new FormControl(value, { nonNullable: true }); }

function row(product = '') {
  return new FormGroup({
    product_id: text(product), batch_number: text(), expiry_date: text(),
    received_quantity: text(), unit_purchase_cost: text(), storage_location_id: text(),
    stock_condition: new FormControl<StockCondition>('saleable', { nonNullable: true }),
  });
}

function colomboInput(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const find = (key: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === key)?.value;
  return `${find('year')}-${find('month')}-${find('day')}T${find('hour')}:${find('minute')}`;
}

function offsetArrival(value: string): string | undefined {
  if (!value) return undefined;
  const utc = new Date(value + ':00Z');
  if (Number.isNaN(utc.getTime())) return undefined;
  const part = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(utc).find(item => item.type === 'timeZoneName')?.value;
  return part ? value + ':00' + part.slice(3) : undefined;
}

@Component({
  imports: [AdministrationFeedback, CatalogueChoice, ReactiveFormsModule, RouterLink, LoadingSkeleton],
  templateUrl: './receive-stock.html',
  styleUrl: './receive-stock.css',
})
export class ReceiveStock {
  private readonly api = inject(ReceivingApi);
  private readonly catalogue = inject(CatalogueApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly actor = inject(Session).profile()?.admin_id ?? '';
  private readonly receiptKey = 'superpos.pendingReceipt.' + this.actor;
  private readonly preferences = inject(Preferences);
  protected readonly config = inject(Configuration);
  protected readonly labels = this.preferences.labels;
  protected readonly quantityFields = quantityFields;
  protected readonly lotFields = lotFields;
  protected readonly deliveryFields = deliveryFields;
  protected readonly busy = signal(false);
  protected readonly pending = signal(this.readPending());
  protected readonly error = signal<ReceiptIssue | null>(null);
  protected readonly errorSummary = computed(() => {
    const issue = this.error();
    return issue && !this.messageKey(issue) ? issue : this.config.error();
  });
  protected readonly completed = signal('');
  protected readonly initialProduct = signal<Awaited<ReturnType<CatalogueApi['product']>> | null>(null);
  protected readonly initialID = this.route.snapshot.paramMap.get('productId') ?? '';
  protected readonly products = new FormArray([row(this.initialID)]);
  protected readonly form = new FormGroup({
    supplier: text(), supplier_invoice_number: text(), supplier_billing_date: text(),
    received_at: text(colomboInput()), verification_reference: text(), rows: this.products,
  });
  protected readonly opening = signal(false);
  protected readonly requiredVisible = computed(() =>
    ['product_name', 'received_quantity', 'unit_purchase_cost'].every(key => this.config.show(key)) &&
    (this.opening() || this.config.show('supplier')));
  protected readonly initialLabel = computed(() => {
    const product = this.initialProduct();
    return [this.catalogue.translated(product?.product_name), product?.sku].filter(Boolean).join(' · ');
  });

  constructor() {
    const saved = this.pending()?.body;
    if (saved) {
      this.opening.set(saved.kind === 'opening');
      this.form.patchValue({
        supplier: saved.supplier_id ?? '', supplier_invoice_number: saved.supplier_invoice_number ?? '',
        supplier_billing_date: saved.supplier_billing_date ?? '',
        received_at: saved.received_at ? colomboInput(new Date(saved.received_at)) : '',
        verification_reference: saved.verification_reference ?? '',
      });
      this.products.clear();
      for (const input of saved.rows) {
        const field = row();
        field.patchValue(input);
        this.products.push(field);
      }
    }
    if (uuid.test(this.initialID)) {
      void this.catalogue.product(this.initialID).then(
        product => this.initialProduct.set(product),
        error => this.error.set(administrationError(error)),
      );
    }
  }

  protected setKind(kind: string): void {
    this.opening.set(kind === 'opening');
    this.error.set(null);
  }

  protected addRow(): void {
    if (this.products.length >= 50) return;
    const index = this.products.length;
    this.products.push(row());
    if (this.config.show('product_name')) this.focusField(this.fieldId('product_name', index));
  }

  protected removeRow(index: number): void {
    if (this.products.length > 1) {
      this.products.removeAt(index);
      if (this.error()?.row_index !== undefined) this.error.set(null);
    }
  }

  protected inputType(key: string): 'date' | 'datetime-local' | 'text' {
    if (key === 'received_at') return 'datetime-local';
    return key.endsWith('_date') ? 'date' : 'text';
  }

  protected fieldId(field: string, index?: number): string {
    if (field === 'product_name') field = 'product';
    if (field === 'storage_location') field = 'location';
    return 'receive-' + field + (index === undefined ? '' : '-' + index);
  }

  protected fieldError(field: string, index?: number): string {
    const issue = this.error();
    if (!issue || issue.field !== field || issue.row_index !== index) return '';
    const key = this.messageKey(issue);
    return key ? this.labels()[key] : '';
  }

  protected clearFieldError(field: string, index?: number): void {
    if (this.error()?.field === field && this.error()?.row_index === index) this.error.set(null);
  }

  private messageKey(issue: ReceiptIssue) {
    if (!issue.field) return undefined;
    if (Object.hasOwn(postingErrors, issue.code)) return postingErrors[issue.code as keyof typeof postingErrors];
    if (issue.code === 'invalid_field' && Object.hasOwn(entryErrors, issue.field)) {
      return entryErrors[issue.field as keyof typeof entryErrors];
    }
    return undefined;
  }

  private focusIssue(issue: ReceiptIssue): void {
    if (!issue.field || !this.messageKey(issue)) return;
    this.focusField(this.fieldId(issue.field, issue.row_index));
  }

  private focusField(id: string): void {
    afterNextRender(() => this.document.getElementById(id)?.focus(), { injector: this.injector });
  }

  protected async submit(): Promise<void> {
    if (this.busy() || this.completed()) return;
    let pending = this.pending();
    if (!pending) {
      if (!this.requiredVisible()) return;
      const body = this.prepare();
      if (!body) return;
      pending = { actor: this.actor, key: crypto.randomUUID(), body };
      this.setPending(pending);
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await this.api.postReceipt(pending.key, pending.body);
      this.completed.set(result.id);
      this.setPending(null);
      await this.router.navigate(['/inventory', 'receipts', result.id], { replaceUrl: true });
    } catch (error: unknown) {
      const response = administrationError(error);
      const failure: ReceiptIssue = { ...response, field: response.field === 'supplier_id' ? 'supplier' : response.field };
      this.error.set(failure);
      if (error instanceof HttpErrorResponse && (
        error.status === 400 || error.status === 422 ||
        error.status === 409 && failure.code !== 'stock_receipt_key_conflict'
      )) {
        this.setPending(null);
        this.focusIssue(failure);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private prepare(): StockReceiptInput | null {
    const values = this.form.getRawValue();
    if (!this.opening() && !values.supplier) return this.invalid('supplier');
    const verification_reference = values.verification_reference.trim();
    if (this.opening() && !verification_reference) return this.invalid('verification_reference');
    const arrival = this.config.show('received_at') ? offsetArrival(values.received_at) : undefined;
    if (values.received_at && this.config.show('received_at') && (!arrival || Date.parse(arrival) > Date.now())) {
      return this.invalid('received_at');
    }
    const today = colomboInput().slice(0, 10);
    const rows: StockReceiptRowInput[] = [];
    for (const [index, value] of values.rows.entries()) {
      const quantity = value.received_quantity.trim();
      const cost = value.unit_purchase_cost.trim();
      if (!value.product_id) return this.invalid('product_name', index);
      if (!decimal.test(quantity) || !/[1-9]/.test(quantity)) return this.invalid('received_quantity', index);
      if (!decimal.test(cost)) return this.invalid('unit_purchase_cost', index);
      if (value.expiry_date && this.config.show('expiry_date') && value.expiry_date <= today) {
        return this.invalid('expiry_date', index, 'expired_receipt_lot');
      }
      rows.push({
        product_id: value.product_id,
        received_quantity: quantity,
        unit_purchase_cost: cost,
        ...(value.batch_number.trim() && this.config.show('batch_number') && { batch_number: value.batch_number.trim() }),
        ...(value.expiry_date && this.config.show('expiry_date') && { expiry_date: value.expiry_date }),
        ...(value.storage_location_id && this.config.show('storage_location') && { storage_location_id: value.storage_location_id }),
        ...(this.opening() && this.config.show('stock_condition') && { stock_condition: value.stock_condition }),
      });
    }
    const timing = arrival ? { received_at: arrival } : {};
    if (this.opening()) return { kind: 'opening', verification_reference, rows, ...timing };
    return {
      kind: 'purchase', supplier_id: values.supplier, rows, ...timing,
      ...(values.supplier_invoice_number.trim() && this.config.show('supplier_invoice_number') &&
        { supplier_invoice_number: values.supplier_invoice_number.trim() }),
      ...(values.supplier_billing_date && this.config.show('supplier_billing_date') &&
        { supplier_billing_date: values.supplier_billing_date }),
    };
  }

  private invalid(field: string, row_index?: number, code = 'invalid_field'): null {
    const issue = { code, field, row_index, request_id: '' };
    this.error.set(issue);
    this.focusIssue(issue);
    return null;
  }

  private readPending(): PendingReceipt | null {
    try {
      const serialized = sessionStorage.getItem(this.receiptKey);
      const saved = serialized ? JSON.parse(serialized) as PendingReceipt : null;
      return saved && saved.actor === this.actor && uuid.test(saved.key) && Array.isArray(saved.body?.rows) ? saved : null;
    } catch {
      return null;
    }
  }

  private setPending(pending: PendingReceipt | null): void {
    this.pending.set(pending);
    try {
      if (pending) sessionStorage.setItem(this.receiptKey, JSON.stringify(pending));
      else sessionStorage.removeItem(this.receiptKey);
    } catch {
      // The active page can still retry if browser storage is unavailable.
    }
  }
}
