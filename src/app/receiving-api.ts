import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { administrationError } from './administration';
import type { components, operations } from './receiving.generated';
import { Session } from './session';

type Schemas = components['schemas'];
export type StockLocation = Schemas['StockLocation'];
export type LocationQuery = NonNullable<operations['listStockLocations']['parameters']['query']>;
export type StockReceipt = Schemas['StockReceipt'];
export type StockReceiptSummary = Schemas['StockReceiptSummary'];
export type ReceiptQuery = NonNullable<operations['listStockReceipts']['parameters']['query']>;
export type StockReceiptInput = Schemas['StockReceiptInput'];
export type StockReceiptRowInput = Schemas['StockReceiptRowInput'];
export type StockCondition = Schemas['StockCondition'];

export function stockLocationLabels(location: StockLocation): Schemas['Labels'] {
  return {
    en: location.storage_location_name_english,
    si: location.storage_location_name_sinhala,
    ta: location.storage_location_name_tamil,
  };
}

const locations = '/api/v1/stock-locations';
const receipts = '/api/v1/stock-receipts';
const options = { timeout: 12000 } as const;

@Injectable({ providedIn: 'root' })
export class ReceivingApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);

  stockLocations(query: LocationQuery) {
    const params = new HttpParams({ fromObject: { ...query } });
    return this.request(this.http.get<Schemas['StockLocationPage']>(locations, { ...options, params }));
  }

  createLocation(change: Schemas['StockLocationCreate']) {
    return this.request(this.http.post<StockLocation>(locations, change, options));
  }

  updateLocation(id: string, change: Schemas['StockLocationPatch']) {
    return this.request(this.http.patch<StockLocation>(locations + '/' + encodeURIComponent(id), change, options));
  }

  receipt(id: string) {
    return this.request(this.http.get<StockReceipt>(receipts + '/' + encodeURIComponent(id), options));
  }

  stockReceipts(query: ReceiptQuery) {
    const params = new HttpParams({ fromObject: { ...query } });
    return this.request(this.http.get<Schemas['StockReceiptPage']>(receipts, { ...options, params }));
  }

  postReceipt(key: string, body: StockReceiptInput) {
    return this.request(this.http.post<Schemas['StockReceiptPosted']>(receipts, body, {
      ...options, headers: { 'Idempotency-Key': key },
    }));
  }

  private async request<T>(response: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(response);
    } catch (error: unknown) {
      if (administrationError(error).code === 'authentication_required') void this.session.verifyVisible();
      throw error;
    }
  }
}
