import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { administrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { methods, SalePage, SaleQuery, saleDisplay, saleMoney, saleTerm, saleUnits, SalesApi, SalesError } from './sales-api';
import { createSearchInput } from './search-input';

@Component({
  imports: [RouterLink, AdministrationFeedback, LoadingSkeleton],
  templateUrl: './sales-history.html',
  styleUrls: ['./sales.css'],
})
export class SalesHistory {
  private readonly api = inject(SalesApi);
  private readonly initial = this.api.historyView();
  protected readonly configuration = inject(Configuration);
  protected readonly showSearch = computed(() => [
    'invoice_number', 'product_name', 'barcode', 'payment_reference', 'customer_name', 'customer_mobile_number',
  ].some(key => this.configuration.show(key)));
  protected readonly preferences = inject(Preferences);
  protected readonly labels = this.preferences.labels;
  protected readonly page = signal<SalePage | null>(null);
  protected readonly cursors = signal<(string | undefined)[]>(this.initial?.cursors ?? [undefined]);
  protected readonly filters = signal<SaleQuery>(this.initial?.query ?? {});
  protected readonly loading = signal(false);
  protected readonly error = signal<SalesError | null>(null);
  protected readonly methods = methods;
  protected readonly statuses = ['unpaid', 'partial', 'paid'] as const;
  protected readonly columns = [
    'invoice_number', 'transaction_date', 'transaction_time', 'customer_name', 'item_count', 'subtotal',
    'total_discount', 'grand_total', 'payment_method', 'payment_status', 'sale_status', 'refund_status',
  ] as const;
  protected readonly summaryKeys = [
    'gross_sales', 'net_sales', 'total_transactions', 'total_discounts', 'total_refunds',
    'total_collected', 'average_transaction_value', 'gross_profit', 'outstanding_payments',
  ] as const;
  protected readonly dates = [
    { title: 'transaction_date', from: 'date_from', to: 'date_to', type: 'date' },
    { title: 'transaction_time', from: 'time_from', to: 'time_to', type: 'time' },
    { title: 'grand_total', from: 'total_min', to: 'total_max', type: 'number' },
  ] as const;
  protected readonly searchInput = createSearchInput(q => this.change('q', q.trim()), this.initial?.query.q);
  private readonly refresh = signal(0);
  protected readonly display = saleDisplay;

  constructor() {
    effect(onCleanup => {
      if (!this.configuration.ready()) return;
      this.configuration.fields();
      const filters = this.filters();
      const visible = this.visibleFilters(filters);
      if (Object.keys(visible).length !== Object.keys(filters).length) {
        if (!this.showSearch()) this.searchInput.reset();
        this.filters.set(visible);
        this.cursors.set([undefined]);
        return;
      }
      const cursors = this.cursors();
      const cursor = cursors.at(-1);
      this.refresh();
      this.api.rememberHistory(filters, cursors);
      this.page.set(null);
      this.error.set(null);
      const query = this.validate(filters);
      if (!query) {
        this.loading.set(false);
        this.error.set({ code: 'salesDateRangeError', request_id: '' });
        return;
      }
      this.loading.set(true);
      let active = true;
      onCleanup(() => { active = false; });
      void this.api.history({ ...query, ...(cursor && { cursor }) }).then(result => {
        if (active) this.page.set(result);
      }).catch((error: unknown) => {
        if (active) this.error.set(administrationError(error));
      }).finally(() => {
        if (active) this.loading.set(false);
      });
    });
  }

  protected change(key: keyof SaleQuery, value: string): void {
    this.filters.update(previous => {
      const next = { ...previous };
      if (value) Object.assign(next, { [key]: value });
      else delete next[key];
      return next;
    });
    this.cursors.set([undefined]);
  }

  protected clear(): void {
    this.searchInput.reset();
    this.filters.set({});
    this.cursors.set([undefined]);
  }

  protected move(forward: boolean): void {
    const next = this.page()?.next_cursor;
    if (forward && next) this.cursors.update(cursors => [...cursors, next]);
    if (!forward && this.cursors().length > 1) this.cursors.update(cursors => cursors.slice(0, -1));
  }

  protected retry(): void { this.refresh.update(value => value + 1); }

  protected term(value: string | null | undefined): string { return saleTerm(this.labels(), value); }

  protected numeric(key: string): boolean { return ['item_count', 'subtotal', 'total_discount', 'grand_total'].includes(key); }

  protected date(value: string | null | undefined, type: 'transaction_time' | 'transaction_date'): string {
    return value ? new Intl.DateTimeFormat(this.preferences.language(), {
      timeZone: 'Asia/Colombo', ...(type === 'transaction_date' ? { dateStyle: 'medium' } : { timeStyle: 'short' }),
    }).format(new Date(value)) : '—';
  }

  private visibleFilters(filters: SaleQuery): SaleQuery {
    const out = { ...filters };
    if (!this.showSearch()) delete out.q;
    for (const field of ['payment_method', 'payment_status', 'discount_applied'] as const) {
      if (!this.configuration.show(field)) delete out[field];
    }
    for (const control of this.dates) {
      if (!this.configuration.show(control.title)) {
        delete out[control.from];
        delete out[control.to];
      }
    }
    return out;
  }

  private validate(filters: SaleQuery): SaleQuery | null {
    const out = { ...filters };
    const { date_from: day, date_to: last, time_from: start, time_to: end, total_min: low, total_max: high } = out;
    const min = low ? saleMoney(low) : null;
    const max = high ? saleMoney(high) : null;
    if (day && last && day > last || start && end && start >= end || low && !min || high && !max ||
        min && max && saleUnits(min) > saleUnits(max)) return null;
    if (min) out.total_min = min;
    if (max) out.total_max = max;
    return out;
  }
}
