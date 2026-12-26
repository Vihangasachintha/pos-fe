import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { ReceivingApi, StockReceiptSummary } from './receiving-api';
import { createSearchInput } from './search-input';

@Component({
  imports: [RouterLink, AdministrationFeedback, LoadingSkeleton],
  templateUrl: './stock-receipt-history.html',
  styles: `
    .admin-heading { align-items: end; }
    .catalogue-label { flex: 1 1 14rem; max-inline-size: 24rem; min-inline-size: 0; color: var(--support); font-weight: 600; }
    .catalogue-label input { color: var(--ink); font-weight: 400; }
    .table-region { border: 1px solid var(--line); border-radius: 0.625rem; padding-block-end: 0; }
    .history-table th, .history-table td { padding: 0.625rem 0.75rem; }
    .history-table thead { background: var(--field); }
    .history-table th { color: var(--ink); overflow-wrap: normal; }
    .history-table td { vertical-align: top; }
    .history-table tbody tr:last-child td { border-block-end: 0; }
    .receipt-link { min-inline-size: 12rem; max-inline-size: 16rem; }
    .receipt-link a { font-weight: 600; text-underline-offset: 0.2em; }
    .receipt-kind { overflow-wrap: normal; }
    .numeric { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .history-pagination { margin-block-start: 1rem; }
  `,
})
export class StockReceiptHistory {
  private readonly api = inject(ReceivingApi);
  protected readonly configuration = inject(Configuration);
  protected readonly preferences = inject(Preferences);
  protected readonly labels = this.preferences.labels;
  protected readonly receipts = signal<StockReceiptSummary[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly cursors = signal<(string | undefined)[]>([undefined]);
  protected readonly loading = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly query = signal('');
  protected readonly searchInput = createSearchInput(value => {
    this.query.set(value.trim());
    this.cursors.set([undefined]);
  });
  private readonly refresh = signal(0);

  constructor() {
    effect(onCleanup => {
      if (!this.configuration.fields()?.revision) return;
      const q = this.query();
      const cursor = this.cursors().at(-1);
      this.refresh();
      this.loading.set(true);
      this.error.set(null);
      this.next.set(null);
      let active = true;
      onCleanup(() => { active = false; });
      void this.api.stockReceipts({ ...(q && { q }), ...(cursor && { cursor }) }).then(result => {
        if (!active) return;
        this.receipts.set(result.items);
        this.next.set(result.next_cursor);
      }).catch((error: unknown) => {
        if (active) this.error.set(administrationError(error));
      }).finally(() => {
        if (active) this.loading.set(false);
      });
    });
  }

  protected page(forward: boolean): void {
    const cursor = this.next();
    if (forward && cursor) this.cursors.update(history => [...history, cursor]);
    if (!forward && this.cursors().length > 1) this.cursors.update(history => history.slice(0, -1));
  }

  protected reload(): void { this.refresh.update(value => value + 1); }
}
