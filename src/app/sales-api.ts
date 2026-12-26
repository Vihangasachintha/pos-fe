import { HttpClient, HttpParams } from '@angular/common/http';
import { effect, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { administrationError } from './administration';
import type { components as PaymentContract } from './api.generated';
import type { components, operations } from './sales-history.generated';
import { Session } from './session';

type Schemas = components['schemas'];
export type SaleQuery = NonNullable<operations['listSales']['parameters']['query']>;
export type SalePage = Schemas['SalePage'];
export type SalesError = Schemas['Error'];
export type SaleDetail = Schemas['SaleDetail'];
export type SalePayment = Schemas['Payment'];
export type SaleItem = Schemas['Item'];
export type SaleRefund = Schemas['RefundRecord'];
export type RefundLine = Schemas['ReturnLine'];
export type RefundTender = Schemas['RefundTender'];
export type RefundQuote = Schemas['RefundQuote'];
export type RefundRequest = Schemas['RefundInput'];
export type Settlement = Schemas['RefundSettlement'];
export type Collection = PaymentContract['schemas']['CollectionPayment'];
export type PaymentMethod = Collection['payment_method'];
export type SaleCommand =
  | { action: 'payment'; body: Collection }
  | { action: 'refund'; body: RefundRequest }
  | { action: 'settlement'; leg: string; body: Settlement };

const options = { timeout: 12000 } as const;
const base = '/api/v1/sales';
export const methods = ['cash', 'card', 'qr', 'bank_transfer'] as const;
export const providerReference = /^[a-z0-9][a-z0-9_-]{0,31}:[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function saleMoney(value: string): string | null {
  if (!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return whole + '.' + fraction.padEnd(2, '0');
}

export function saleUnits(value: string): bigint {
  return BigInt(value.replace('.', ''));
}

export function saleDisplay(value: string | number | null | undefined, kind: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (kind !== 'money') return String(value);
  const [whole, fraction] = String(value).split('.');
  return 'LKR ' + (whole ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? '.' + fraction : '');
}

export function saleTerm(labels: Record<string, string>, value: string | null | undefined): string {
  return value ? labels['sales_' + value] ?? labels['stock_' + value] ?? value : '—';
}

@Injectable({ providedIn: 'root' })
export class SalesApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly savedHistory = signal<{ actor: string; query: SaleQuery; cursors: (string | undefined)[] } | null>(null);

  constructor() {
    effect(() => {
      if (!this.session.profile()) this.savedHistory.set(null);
    });
  }

  historyView() {
    const saved = this.savedHistory();
    return saved?.actor === this.session.profile()?.admin_id ? saved : null;
  }

  rememberHistory(query: SaleQuery, cursors: (string | undefined)[]): void {
    const actor = this.session.profile()?.admin_id;
    if (actor) this.savedHistory.set({ actor, query, cursors });
  }

  history(query: SaleQuery) {
    return this.request(this.http.get<SalePage>(base, { ...options, params: new HttpParams({ fromObject: { ...query } }) }));
  }

  detail(id: string) {
    return this.request(this.http.get<SaleDetail>(base + '/' + encodeURIComponent(id), options));
  }

  preview(id: string, lines: RefundLine[]) {
    return this.request(this.http.post<RefundQuote>(base + '/' + encodeURIComponent(id) + '/refund-preview', { lines }, options));
  }

  submit(id: string, key: string, change: SaleCommand) {
    const path = change.action === 'payment' ? '/payments' : change.action === 'refund' ? '/refunds'
      : '/refunds/' + encodeURIComponent(change.leg) + '/settlement';
    return this.request(this.http.post<
      PaymentContract['schemas']['PaymentReceipt'] | Schemas['RefundResult']
    >(base + '/' + encodeURIComponent(id) + path, change.body, { ...options, headers: { 'Idempotency-Key': key } }));
  }

  private async request<T>(response: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(response);
    } catch (error: unknown) {
      if (administrationError(error).code.toUpperCase() === 'AUTHENTICATION_REQUIRED') void this.session.verifyVisible();
      throw error;
    }
  }
}
