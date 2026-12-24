import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import type { components, operations } from './administration.generated';
import placementMessages from './placement-messages.json';
import { Language, Preferences } from './preferences';
import { Session } from './session';

type Schemas = components['schemas'];
export type Field = Schemas['Field'];
export type Fields = Schemas['Fields'];
export type FieldPatch = Schemas['FieldPatch'];
export type StoreLanguages = Schemas['Languages'];
export type Supplier = Schemas['Supplier'];
export type SupplierCreate = Schemas['SupplierCreate'];
export type SupplierPatch = Schemas['SupplierPatch'];
export type SupplierPage = Schemas['SupplierPage'];
export type SupplierQuery = NonNullable<operations['listSuppliers']['parameters']['query']>;
export type AdministrationError = Schemas['Error'];

const options = { timeout: 12000 } as const;

export function administrationError(error: unknown): AdministrationError {
  if (error instanceof HttpErrorResponse && error.error && typeof error.error.code === 'string' &&
      typeof error.error.request_id === 'string') {
    return error.error as AdministrationError;
  }
  return { code: 'unavailable', request_id: '' };
}

export function fieldLabel(field: Field, language: Language): string {
  const values = { en: field.name_english, si: field.name_sinhala, ta: field.name_tamil };
  return values[language] || values.en || values.si || values.ta;
}

export function placementLabel(label: string, language: Language): string {
  return placementMessages[label as keyof typeof placementMessages]?.[language] ?? label;
}

export function enabledLanguages(value: StoreLanguages): Language[] {
  return (['en', 'si', 'ta'] as const).filter(language =>
    ({ en: value.english_enabled, si: value.sinhala_enabled, ta: value.tamil_enabled })[language]);
}

function params(query: SupplierQuery): HttpParams {
  return new HttpParams({ fromObject: { ...query } });
}

@Injectable({ providedIn: 'root' })
export class Administration {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);

  private async request<T>(response: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(response);
    } catch (error: unknown) {
      if (administrationError(error).code === 'authentication_required') void this.session.verifyVisible();
      throw error;
    }
  }

  fields() {
    return this.request(this.http.get<Fields>('/api/v1/settings/fields', options));
  }

  saveFields(change: FieldPatch) {
    return this.request(this.http.patch<Fields>('/api/v1/settings/fields', change, options));
  }

  languages() {
    return this.request(this.http.get<StoreLanguages>('/api/v1/settings/languages', options));
  }

  saveLanguages(change: StoreLanguages) {
    return this.request(this.http.patch<StoreLanguages>('/api/v1/settings/languages', change, options));
  }

  suppliers(query: SupplierQuery) {
    return this.request(this.http.get<SupplierPage>('/api/v1/suppliers', { ...options, params: params(query) }));
  }

  supplier(id: string) {
    return this.request(this.http.get<Supplier>('/api/v1/suppliers/' + encodeURIComponent(id), options));
  }

  lookupSuppliers(query: Omit<SupplierQuery, 'status'>) {
    return this.request(this.http.get<Schemas['SupplierLookup']>('/api/v1/suppliers/lookup', {
      ...options, params: params(query),
    }));
  }

  createSupplier(change: SupplierCreate) {
    return this.request(this.http.post<Supplier>('/api/v1/suppliers', change, options));
  }

  updateSupplier(id: string, change: SupplierPatch) {
    return this.request(this.http.patch<Supplier>('/api/v1/suppliers/' + encodeURIComponent(id), change, options));
  }
}

@Injectable({ providedIn: 'root' })
export class Configuration {
  private readonly api = inject(Administration);
  private readonly session = inject(Session);
  private readonly preferences = inject(Preferences);
  private readonly actor = computed(() => this.session.profile()?.admin_id);
  private readonly fieldState = signal<Fields | null>(null);
  private readonly languageState = signal<StoreLanguages | null>(null);
  private readonly errorState = signal<AdministrationError | null>(null);
  private readonly channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('superpos.configuration');
  private sequence = 0;
  private readonly index = computed(() => new Map(this.fieldState()?.fields.map(field => [field.key, field])));
  readonly fields = this.fieldState.asReadonly();
  readonly languages = this.languageState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly ready = computed(() => !!this.fieldState() && !!this.languageState());

  constructor() {
    effect(() => {
      if (this.actor()) {
        void this.refresh();
      } else {
        this.sequence++;
        this.fieldState.set(null);
        this.languageState.set(null);
        this.errorState.set(null);
        this.preferences.configureLanguages(null);
      }
    });
    this.channel?.addEventListener('message', () => { void this.refresh(); });
  }

  show(key: string): boolean {
    const field = this.index().get(key);
    return !!field?.enabled && (!field.requires || !!this.index().get(field.requires)?.enabled);
  }

  label(key: string): string {
    const field = this.index().get(key);
    return field ? fieldLabel(field, this.preferences.language()) : key;
  }

  async refresh(): Promise<void> {
    const actor = this.actor();
    if (!actor) return;
    const sequence = ++this.sequence;
    this.errorState.set(null);
    try {
      const [fields, languages] = await Promise.all([this.api.fields(), this.api.languages()]);
      if (sequence !== this.sequence || actor !== this.actor()) return;
      this.fieldState.set(fields);
      this.languageState.set(languages);
      this.preferences.configureLanguages({ options: enabledLanguages(languages), fallback: languages.default_language });
    } catch (error: unknown) {
      if (sequence === this.sequence && actor === this.actor()) this.errorState.set(administrationError(error));
    }
  }

  changed(saved: Fields | StoreLanguages): void {
    this.sequence++;
    if ('fields' in saved) this.fieldState.set(saved);
    else {
      this.languageState.set(saved);
      this.preferences.configureLanguages({ options: enabledLanguages(saved), fallback: saved.default_language });
    }
    this.channel?.postMessage('settings-changed');
  }
}
