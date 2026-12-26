import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { Administration, administrationError, Configuration } from './administration';
import type { components, operations } from './catalogue.generated';
import { Preferences } from './preferences';
import { ReceivingApi, stockLocationLabels } from './receiving-api';
import { Session } from './session';

type Schemas = components['schemas'];
export type Product = Schemas['Product'];
export type ProductWrite = Schemas['ProductPatch'];
export type ProductQuery = NonNullable<operations['listProducts']['parameters']['query']>;
export type ProductPage = Schemas['ProductPage'];
export type PriceInput = Schemas['PriceInput'];
export type Classification = Schemas['Classification'];
export type Directory = 'categories' | 'brands';
export type ChoiceKind = Directory | 'suppliers' | 'products' | 'stockLocations';
export type Reassignment = Schemas['Reassignment'];
export type Choice = { id: string; label: string } | { id: string; labels: Schemas['Labels']; sku?: string };

const options = { timeout: 12000 } as const;

@Injectable({ providedIn: 'root' })
export class CatalogueApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly administration = inject(Administration);
  private readonly configuration = inject(Configuration);
  private readonly preferences = inject(Preferences);
  private readonly receiving = inject(ReceivingApi);

  translated(value?: Schemas['Labels']): string {
    return value?.[this.preferences.language()] ||
      value?.[this.configuration.languages()?.default_language ?? 'en'] ||
      value?.en || value?.si || value?.ta || '';
  }

  classification(item: Classification): string {
    return this.translated(this.classificationLabels(item));
  }

  private classificationLabels(item: Classification): Schemas['Labels'] {
    return item.brand_name
      ? { en: item.brand_name, si: item.brand_name_sinhala, ta: item.brand_name_tamil }
      : item;
  }

  private async request<T>(response: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(response);
    } catch (error: unknown) {
      if (administrationError(error).code === 'authentication_required') void this.session.verifyVisible();
      throw error;
    }
  }

  products(query: ProductQuery) {
    const params = new HttpParams({ fromObject: { ...query } });
    return this.request(this.http.get<ProductPage>('/api/v1/products', { ...options, params }));
  }

  product(id: string) {
    return this.request(this.http.get<Product>(this.url('products', id), options));
  }

  createProduct(change: Schemas['ProductCreate']) {
    return this.request(this.http.post<Product>(this.url('products'), change, options));
  }

  updateProduct(id: string, change: ProductWrite) {
    return this.request(this.http.patch<Product>(this.url('products', id), change, options));
  }

  previewPrice(change: PriceInput) {
    return this.request(this.http.post<Schemas['PricePreview']>(this.url('products', 'price-preview'), change, options));
  }

  directory(kind: Directory, q: string, cursor?: string) {
    const params = new HttpParams({ fromObject: cursor ? { q, cursor } : { q } });
    return this.request(this.http.get<Schemas['ClassificationPage']>(this.url(kind), { ...options, params }));
  }

  async choices(kind: ChoiceKind, q: string, cursor?: string, includeInactive = false): Promise<{ items: Choice[]; next: string | null }> {
    const query = cursor ? { q, cursor } : { q };
    if (kind === 'products') {
      const result = await this.products(query);
      return {
        items: result.items.map(item => ({ id: item.id, labels: item.product_name ?? {}, sku: item.sku })),
        next: result.next_cursor,
      };
    }
    if (kind === 'stockLocations') {
      const result = await this.receiving.stockLocations({ ...query, ...(includeInactive ? {} : { active: true }) });
      return {
        items: result.items.map(item => ({ id: item.id, labels: stockLocationLabels(item) })),
        next: result.next_cursor,
      };
    }
    if (kind !== 'suppliers') {
      const result = await this.directory(kind, q, cursor);
      return {
        items: result.items.map(item => ({ id: item.id, labels: this.classificationLabels(item) })),
        next: result.next_cursor,
      };
    }
    const suppliers = await (includeInactive ? this.administration.suppliers(query) : this.administration.lookupSuppliers(query));
    return {
      items: suppliers.items.map(item => ({ id: item.id, label: item.company_name || item.supplier_name || '' })),
      next: suppliers.next_cursor,
    };
  }

  async supplierName(id: string): Promise<string> {
    const supplier = await this.administration.supplier(id);
    return supplier.company_name || supplier.supplier_name || '';
  }

  saveClassification(kind: Directory, change: Schemas['CategoryCreate'] | Partial<Schemas['BrandCreate']>, current: Classification | null) {
    return current
      ? this.request(this.http.patch<Classification>(this.url(kind, current.id), { ...change, revision: current.revision }, options))
      : this.request(this.http.post<Classification>(this.url(kind), change, options));
  }

  deleteClassification(kind: Directory, item: Classification) {
    return this.request(this.http.delete<void>(this.url(kind, item.id), { ...options, body: { revision: item.revision } }));
  }

  previewReassignment(kind: Directory, id: string, target: string) {
    return this.request(this.http.get<Reassignment>(this.url(kind, id) + '/reassignment', {
      ...options, params: { target_id: target },
    }));
  }

  reassign(kind: Directory, id: string, change: Schemas['ReassignmentWrite']) {
    return this.request(this.http.post<Reassignment>(this.url(kind, id) + '/reassignment', change, options));
  }

  private url(kind: Directory | 'products', id?: string) {
    return '/api/v1/' + kind + (id ? '/' + encodeURIComponent(id) : '');
  }
}

export function moneyDisplay(value?: string): string {
  if (value === undefined) return '—';
  const [whole = '0', fraction = ''] = value.split('.');
  return 'LKR ' + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction.replace(/0+$/, '').padEnd(2, '0');
}

export function quantityDisplay(value: string): string {
  return value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export const categoryKeys = ['category_name_english', 'category_name_sinhala', 'category_name_tamil'] as const;
export const brandKeys = ['brand_name', 'brand_name_sinhala', 'brand_name_tamil'] as const;
export function classificationVisible(config: Configuration, kind: Directory): boolean {
  return kind === 'brands' ? config.show('brand_name') : categoryKeys.some(key => config.show(key));
}
