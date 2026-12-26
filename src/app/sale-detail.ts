import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, effect, inject, Injector, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import {
  Collection, methods, PaymentMethod, providerReference, RefundLine, RefundQuote, RefundTender, SaleCommand,
  SaleDetail as Detail, saleDisplay, SaleItem, saleMoney, SalePayment, SaleRefund, SalesApi, saleTerm, saleUnits,
} from './sales-api';
import { Session } from './session';

type ReturnDraft = { quantity: string; restock: string; disposition: RefundLine['disposition'] };
type TenderDraft = { amount: string; reference: string; status: 'pending' | 'confirmed' };
type Pending = { key: string; command: SaleCommand };
const emptyReturn: ReturnDraft = { quantity: '', restock: '0', disposition: 'held' };
const emptyTender: TenderDraft = { amount: '', reference: '', status: 'pending' };

@Component({
  imports: [RouterLink, AdministrationFeedback, LoadingSkeleton],
  templateUrl: './sale-detail.html',
  styleUrls: ['./sales.css'],
})
export class SaleDetail {
  private readonly api = inject(SalesApi);
  private readonly session = inject(Session);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);
  private readonly id = toSignal(this.route.paramMap.pipe(map(params => params.get('id') ?? '')), { initialValue: '' });
  private readonly actor = computed(() => this.session.profile()?.admin_id ?? '');
  private readonly storageKey = computed(() => 'superpos.sale-command.' + this.actor() + '.' + this.id());
  protected readonly configuration = inject(Configuration);
  private readonly settingsRevision = computed(() => this.configuration.fields()?.revision);
  protected readonly preferences = inject(Preferences);
  protected readonly labels = this.preferences.labels;
  protected readonly detail = signal<Detail | null>(null);
  protected readonly loading = signal(false);
  protected readonly failure = signal<AdministrationError | null>(null);
  protected readonly posting = signal(false);
  protected readonly pending = signal<Pending | null>(null);
  protected readonly postError = signal<AdministrationError | null>(null);
  protected readonly formError = signal('');
  protected readonly invalidControl = signal('');
  protected readonly notice = signal('');
  protected readonly display = saleDisplay;
  protected readonly paymentForm = signal(false);
  protected readonly refundForm = signal(false);
  protected readonly paymentMethod = signal<PaymentMethod>('cash');
  protected readonly paymentStatus = signal<'confirmed' | 'pending'>('confirmed');
  protected readonly quote = signal<RefundQuote | null>(null);
  protected readonly quoting = signal(false);
  protected readonly reason = signal('');
  private readonly returnDraft = signal<Record<string, ReturnDraft>>({});
  private readonly tenderDraft = signal<Record<string, TenderDraft>>({});
  private readonly refresh = signal(0);
  private readonly refundRevision = signal(0);
  protected readonly settling = signal('');
  protected readonly replacing = signal(false);
  protected readonly settlementOutcome = signal<'confirmed' | 'failed' | 'pending'>('confirmed');
  protected readonly canCollect = computed(() => this.configuration.show('payment_method') && this.configuration.show('payment_amount'));
  protected readonly canRefund = computed(() => ['returned_quantity', 'refund_amount', 'refund_reason'].every(key => this.configuration.show(key)));
  protected readonly externalCollections = computed(() => this.configuration.show('payment_reference') && this.configuration.show('payment_status'));
  protected readonly externalRefunds = computed(() => this.configuration.show('refund_reference') && this.configuration.show('refund_status'));
  protected readonly methods = computed(() => this.externalCollections() ? methods : ['cash'] as const);
  protected readonly invoiceKeys = [
    'transaction_id', 'invoice_number', 'transaction_date', 'transaction_time', 'sale_status', 'sale_notes',
  ] as const;
  protected readonly billingKeys = [
    'item_count', 'subtotal', 'item_discount_total', 'invoice_discount', 'loyalty_discount',
    'total_discount', 'taxable_amount', 'tax_amount', 'additional_charges', 'grand_total',
  ] as const;
  protected readonly customerKeys = ['customer_id', 'customer_name', 'customer_mobile_number', 'membership_number'] as const;
  protected readonly itemKeys = [
    'sku', 'barcode', 'product_name', 'batch_number', 'quantity', 'unit_of_measure',
    'unit_selling_price', 'unit_billing_price', 'discount_amount', 'tax_amount', 'line_total',
  ] as const;
  protected readonly paymentKeys = ['payment_date_and_time', 'payment_method', 'payment_reference', 'payment_amount', 'payment_status'] as const;
  protected readonly refundKeys = ['refund_date_and_time', 'refund_method', 'refund_reference', 'refund_amount', 'refund_status', 'refund_reason'] as const;
  protected readonly refundablePayments = computed(() => this.detail()?.payments.filter(leg =>
    saleUnits(leg.refundable_amount) > 0n && (!leg.requires_reference || this.externalRefunds())) ?? []);
  protected readonly returnableItems = computed(() => this.detail()?.items.filter(item => this.quantityUnits(item.returnable_quantity) > 0n) ?? []);

  constructor() {
    effect(() => {
      const id = this.id();
      this.actor();
      untracked(() => {
        this.detail.set(null);
        this.postError.set(null);
        this.notice.set('');
        this.resetForms();
        this.pending.set(id ? this.readPending() : null);
      });
    });
    effect(onCleanup => {
      const id = this.id();
      this.refresh();
      this.settingsRevision();
      if (!id || !this.configuration.ready()) return;
      this.loading.set(true);
      this.failure.set(null);
      let active = true;
      onCleanup(() => { active = false; });
      void this.api.detail(id).then(response => {
        if (active) this.detail.set(response);
      }).catch((error: unknown) => {
        if (active) {
          this.detail.set(null);
          this.failure.set(administrationError(error));
        }
      }).finally(() => { if (active) this.loading.set(false); });
    });
    effect(() => {
      this.settingsRevision();
      const external = this.externalCollections();
      untracked(() => {
        if (!external && this.paymentMethod() !== 'cash') {
          this.paymentForm.set(false);
          this.paymentMethod.set('cash');
        }
        this.invalidateQuote();
      });
    });
  }

  protected reload(): void { this.refresh.update(value => value + 1); }

  protected term(value: string | null | undefined): string { return saleTerm(this.labels(), value); }

  protected invoiceDate(value: string | undefined, date: boolean): string {
    return value ? new Intl.DateTimeFormat(this.preferences.language(), {
      timeZone: 'Asia/Colombo', ...(date ? { dateStyle: 'medium' } : { timeStyle: 'short' }),
    }).format(new Date(value)) : '—';
  }

  protected itemName(item: SaleItem): string { return item.product_name || item.sku || item.id; }
  protected numeric(key: string): boolean {
    return key.endsWith('_price') || ['quantity', 'discount_amount', 'tax_amount', 'line_total'].includes(key);
  }
  protected paymentName(payment: SalePayment): string {
    return [payment.payment_method ? this.term(payment.payment_method) : payment.id, payment.payment_reference].filter(Boolean).join(' · ');
  }

  protected paymentById(id: string): SalePayment | undefined {
    return this.detail()?.payments.find(payment => payment.id === id);
  }

  protected sourceItem(id: string): string {
    const item = this.detail()?.items.find(row => row.id === id);
    return item ? this.itemName(item) : id;
  }

  protected returnLine(id: string): ReturnDraft { return this.returnDraft()[id] ?? emptyReturn; }
  protected tender(id: string): TenderDraft { return this.tenderDraft()[id] ?? emptyTender; }

  protected changeLine(id: string, change: Partial<ReturnDraft>): void {
    this.returnDraft.update(draft => ({ ...draft, [id]: { ...this.returnLine(id), ...change } }));
    this.invalidateQuote();
  }

  protected changeTender(id: string, change: Partial<TenderDraft>): void {
    this.tenderDraft.update(draft => ({ ...draft, [id]: { ...this.tender(id), ...change } }));
    this.formError.set('');
  }

  protected changeReason(reason: string): void {
    this.reason.set(reason);
    this.formError.set('');
  }

  protected changePaymentMethod(value: string): void {
    const method = this.methods().find(choice => choice === value);
    if (!method) return;
    this.paymentMethod.set(method);
    this.paymentStatus.set('confirmed');
  }

  protected changePaymentStatus(value: string): void { this.paymentStatus.set(value === 'pending' ? 'pending' : 'confirmed'); }

  protected collect(amountText: string, reference: string): void {
    this.formError.set('');
    const amount = saleMoney(amountText);
    const invoice = this.detail()?.invoice;
    if (!invoice || !amount || saleUnits(amount) <= 0n || saleUnits(amount) > saleUnits(invoice.collectible_amount)) {
      this.invalid('salesInvalidAmount', 'collect-amount');
      return;
    }
    const method = this.paymentMethod();
    const verified = reference.trim();
    if (method !== 'cash' && !this.validReference(verified, 'collect-reference')) return;
    const body: Collection = method === 'cash' ? { payment_method: method, payment_amount: amount }
      : { payment_method: method, payment_amount: amount, payment_reference: verified, payment_leg_status: this.paymentStatus() };
    void this.submit({ action: 'payment', body });
  }

  protected resolveCollection(payment: SalePayment, outcome: 'confirmed' | 'failed'): void {
    if (!payment.payment_method || payment.payment_method === 'cash' || !payment.payment_amount || !payment.payment_reference) return;
    void this.submit({ action: 'payment', body: { payment_method: payment.payment_method, payment_amount: payment.payment_amount,
      payment_reference: payment.payment_reference, payment_leg_status: outcome } });
  }

  protected async preview(): Promise<void> {
    this.invalidateQuote();
    this.postError.set(null);
    if (!this.reason().trim()) {
      this.invalid('salesMissingReason', 'refund-reason');
      return;
    }
    const lines: RefundLine[] = [];
    for (const item of this.returnableItems()) {
      const draft = this.returnLine(item.id);
      const restockText = this.configuration.show('restocked_quantity') ? draft.restock || '0' : '0';
      if (!draft.quantity && restockText === '0') continue;
      const quantity = this.quantityUnits(draft.quantity);
      const restock = this.quantityUnits(restockText);
      if (quantity <= 0n || quantity > this.quantityUnits(item.returnable_quantity) ||
          item.unit_of_measure === 'piece' && quantity % 1000000n !== 0n) {
        this.invalid('salesInvalidQuantity', 'return-' + item.id);
        return;
      }
      if (restock < 0n || restock > quantity || item.unit_of_measure === 'piece' && restock % 1000000n !== 0n) {
        this.invalid('salesInvalidQuantity', 'restock-' + item.id);
        return;
      }
      lines.push({ sale_item_id: item.id, returned_quantity: draft.quantity, restocked_quantity: restockText, disposition: draft.disposition });
    }
    if (!lines.length) {
      this.invalid('salesInvalidQuantity', 'return-' + this.returnableItems()[0]?.id);
      return;
    }
    const revision = this.refundRevision();
    this.quoting.set(true);
    try {
      const quote = await this.api.preview(this.id(), lines);
      if (revision !== this.refundRevision()) return;
      this.quote.set(quote);
      if (this.refundablePayments().length === 1) {
        const payment = this.refundablePayments()[0];
        if (payment && saleUnits(payment.refundable_amount) >= saleUnits(quote.refund_amount)) {
          this.changeTender(payment.id, { amount: quote.refund_amount });
        }
      }
    } catch (error: unknown) {
      if (revision === this.refundRevision()) this.postError.set(administrationError(error));
    } finally {
      if (revision === this.refundRevision()) this.quoting.set(false);
    }
  }

  protected confirmRefund(): void {
    const quote = this.quote();
    if (!quote) return;
    const reason = this.reason().trim();
    if (!reason) {
      this.invalid('salesMissingReason', 'refund-reason');
      return;
    }
    let total = 0n;
    const legs: RefundTender[] = [];
    for (const payment of this.refundablePayments()) {
      const draft = this.tender(payment.id);
      if (!draft.amount) continue;
      const amount = saleMoney(draft.amount);
      if (!amount || saleUnits(amount) <= 0n || saleUnits(amount) > saleUnits(payment.refundable_amount)) {
        this.invalid('salesInvalidAmount', 'fund-' + payment.id);
        return;
      }
      const cash = !payment.requires_reference;
      const reference = draft.reference.trim();
      if (!cash && !this.validReference(reference, 'fund-reference-' + payment.id)) return;
      legs.push({ payment_id: payment.id, refund_amount: amount, refund_status: cash ? 'confirmed' : draft.status,
        ...(!cash && { refund_reference: reference }) });
      total += saleUnits(amount);
    }
    if (total !== saleUnits(quote.refund_amount)) {
      this.invalid('salesLegTotal', 'fund-' + this.refundablePayments()[0]?.id);
      return;
    }
    const lines = quote.lines.map(({ sale_item_id, returned_quantity, restocked_quantity, disposition }) =>
      ({ sale_item_id, returned_quantity, restocked_quantity, disposition }));
    void this.submit({ action: 'refund', body: { reason, lines, legs } });
  }

  protected editSettlement(leg: SaleRefund, replacement: boolean): void {
    this.settling.set(leg.id);
    this.replacing.set(replacement);
    this.settlementOutcome.set(replacement ? 'pending' : 'confirmed');
    this.formError.set('');
  }

  protected settlementStatus(status: string): void {
    this.settlementOutcome.set(status === 'failed' || status === 'pending' ? status : 'confirmed');
  }

  protected settle(leg: SaleRefund, reference: string): void {
    const replacement = this.replacing();
    const verified = reference.trim();
    if (replacement && !this.validReference(verified, 'replacement-' + leg.id)) return;
    void this.submit({ action: 'settlement', leg: leg.id, body: {
      refund_status: this.settlementOutcome(), ...(replacement && { refund_reference: verified }),
    } });
  }

  protected async submit(command?: SaleCommand): Promise<void> {
    if (this.posting()) return;
    const pending = this.pending() ?? (command ? { key: crypto.randomUUID(), command } : null);
    if (!pending) return;
    this.formError.set('');
    this.postError.set(null);
    this.notice.set('');
    if (!navigator.onLine) {
      this.formError.set('salesOffline');
      return;
    }
    const id = this.id();
    const storageKey = this.storageKey();
    this.keepPending(pending, storageKey);
    this.posting.set(true);
    try {
      await this.api.submit(id, pending.key, pending.command);
      this.keepPending(null, storageKey);
      if (storageKey === this.storageKey()) {
        this.resetForms();
        this.notice.set(pending.command.action === 'payment' ? 'salesPaymentRecorded' : 'salesRefundRecorded');
        this.reload();
      }
    } catch (error: unknown) {
      const failure = administrationError(error);
      if (error instanceof HttpErrorResponse && error.status >= 400 && error.status < 500 &&
          ![401, 408, 429].includes(error.status)) this.keepPending(null, storageKey);
      if (storageKey === this.storageKey()) {
        this.postError.set(failure);
        if (error instanceof HttpErrorResponse && error.status === 409 && !this.pending()) {
          this.invalidateQuote();
          this.reload();
        }
      }
    } finally { this.posting.set(false); }
  }

  protected errorLabel(key: string): string { return (this.labels() as Record<string, string>)[key] ?? key; }

  private validReference(value: string, control: string): boolean {
    if (value.length <= 120 && providerReference.test(value)) return true;
    this.invalid('salesEvidence', control);
    return false;
  }

  private invalid(message: string, control: string): void {
    this.formError.set(message);
    this.invalidControl.set(control);
    afterNextRender(() => this.document.getElementById(control)?.focus(), { injector: this.injector });
  }

  protected fieldInvalid(control: string): boolean {
    return !!this.formError() && this.invalidControl() === control;
  }

  private quantityUnits(value: string): bigint {
    if (!/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(value)) return -1n;
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole + fraction.padEnd(6, '0'));
  }

  private invalidateQuote(): void {
    this.refundRevision.update(value => value + 1);
    this.quote.set(null);
    this.quoting.set(false);
    this.formError.set('');
  }

  private resetForms(): void {
    this.paymentForm.set(false);
    this.refundForm.set(false);
    this.returnDraft.set({});
    this.tenderDraft.set({});
    this.reason.set('');
    this.settling.set('');
    this.invalidateQuote();
  }

  private readPending(): Pending | null {
    try {
      const raw = sessionStorage.getItem(this.storageKey());
      if (!raw) return null;
      const value: Pending = JSON.parse(raw);
      return value?.key && value?.command?.action ? value : null;
    } catch { return null; }
  }

  private keepPending(value: Pending | null, key: string): void {
    if (key === this.storageKey()) this.pending.set(value);
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch { /* The current page can still retry. */ }
  }
}
