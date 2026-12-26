import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { administrationError } from './administration';
import { Session } from './session';
import type { components, operations } from './stock-controls.generated';

type Schemas = components['schemas'];
export type OverviewQuery = NonNullable<operations['listInventory']['parameters']['query']>;
export type MovementQuery = NonNullable<operations['listStockMovements']['parameters']['query']>;
export type OverviewPage = Schemas['OverviewPage'];
export type OverviewItem = Schemas['OverviewItem'];
export type OverviewDetails = Schemas['OverviewDetails'];
export type MovementPage = Schemas['MovementPage'];
export type Movement = Schemas['Movement'];
export type AdjustmentInput = Schemas['AdjustmentInput'];
export type AdjustmentConfirmation = Schemas['AdjustmentConfirmation'];
export type AdjustmentPreview = Schemas['AdjustmentPreview'];
export type StockError = Schemas['Error'];
export type AdjustmentTarget =
  | { batch: string; location?: string; condition: NonNullable<AdjustmentInput['condition']>; caption: string; unit?: string }
  | { original: string; caption: string; unit?: string };

const options = { timeout: 12000 } as const;
const adjustments = '/api/v1/stock-adjustments';

@Injectable({ providedIn: 'root' })
export class StockControlsApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);

  overview(query: OverviewQuery) {
    return this.request(this.http.get<OverviewPage>('/api/v1/inventory', this.queryOptions(query)));
  }

  details(id: string, query: OverviewQuery) {
    return this.request(this.http.get<OverviewDetails>('/api/v1/inventory/' + encodeURIComponent(id), this.queryOptions(query)));
  }

  movements(query: MovementQuery) {
    return this.request(this.http.get<MovementPage>('/api/v1/stock-movements', this.queryOptions(query)));
  }

  preview(body: AdjustmentInput) {
    return this.request(this.http.post<AdjustmentPreview>(adjustments + '/preview', body, options));
  }

  post(key: string, body: AdjustmentConfirmation) {
    return this.request(this.http.post<Schemas['Posted']>(adjustments, body, {
      ...options, headers: { 'Idempotency-Key': key },
    }));
  }

  private queryOptions(query: OverviewQuery | MovementQuery) {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params = params.set(key, String(value));
    }
    return { ...options, params };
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
