import { Component, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi, moneyDisplay, quantityDisplay } from './catalogue';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { ReceivingApi, StockReceipt as Receipt } from './receiving-api';

const receiptID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

@Component({
  imports: [RouterLink, AdministrationFeedback, LoadingSkeleton],
  templateUrl: './stock-receipt.html',
  styles: `
    .receipt-section-title {
      margin-block-end: 0.75rem;
    }
    .receipt-facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
      gap: 0.75rem;
    }
    .receipt-facts > div {
      padding: 0.75rem;
      border: 1px solid var(--line);
      border-radius: 0.625rem;
      background: var(--field);
    }
    .receipt-facts dt {
      color: var(--support);
      font-size: 0.875rem;
      font-weight: 600;
    }
    .receipt-facts dd {
      margin: 0.25rem 0 0;
      color: var(--ink);
      font-size: 1.0625rem;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .receipt-identifier { font-variant-numeric: tabular-nums; }
    .receipt-batches { margin-block-start: 1.5rem; }
    .receipt-batches .table-region {
      border: 1px solid var(--line);
      border-radius: 0.625rem;
      padding-block-end: 0;
    }
    .receipt-table th, .receipt-table td { padding: 0.625rem 0.75rem; }
    .receipt-table th {
      color: var(--ink);
      background: var(--field);
      font-weight: 700;
      white-space: nowrap;
    }
    .receipt-table tbody tr:last-child td { border-block-end: 0; }
    .receipt-table .numeric { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .receipt-actions { margin-block-start: 1rem; }
  `,
})
export class StockReceipt {
  private readonly api = inject(ReceivingApi);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap);
  protected readonly catalogue = inject(CatalogueApi);
  protected readonly money = moneyDisplay;
  protected readonly quantity = quantityDisplay;
  protected readonly configuration = inject(Configuration);
  protected readonly preferences = inject(Preferences);
  protected readonly labels = this.preferences.labels;
  protected readonly receipt = signal<Receipt | null>(null);
  protected readonly error = signal<AdministrationError | null>(null);
  private readonly retryCount = signal(0);

  constructor() {
    effect(onCleanup => {
      const id = this.params()?.get('id');
      if (!id || !this.configuration.ready()) return;
      this.configuration.fields()?.revision;
      this.retryCount();
      this.receipt.set(null);
      this.error.set(null);
      if (!receiptID.test(id)) {
        this.error.set({ code: 'invalid_request', request_id: '' });
        return;
      }
      let active = true;
      onCleanup(() => { active = false; });
      void this.api.receipt(id).then(
        result => { if (active) this.receipt.set(result); },
        error => { if (active) this.error.set(administrationError(error)); },
      );
    });
  }

  protected retry(): void { this.retryCount.update(value => value + 1); }
}
