import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi } from './catalogue';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { ReceivingApi, StockLocation, stockLocationLabels } from './receiving-api';
import { createSearchInput } from './search-input';

const nameKeys = {
  en: 'storage_location_name_english',
  si: 'storage_location_name_sinhala',
  ta: 'storage_location_name_tamil',
} as const;
type NameKey = typeof nameKeys[keyof typeof nameKeys];
const nameFields = [
  { key: nameKeys.en, lang: 'en' },
  { key: nameKeys.si, lang: 'si' },
  { key: nameKeys.ta, lang: 'ta' },
] as const;

@Component({
  imports: [AdministrationFeedback, ReactiveFormsModule, RouterLink, LoadingSkeleton],
  templateUrl: './stock-locations.html',
  styles: `
    form { margin-block-end: 1rem; }
    .location-table { min-inline-size: 32rem; }
    .location-table th { overflow-wrap: normal; }
    .location-table :is(th, td):first-child { min-inline-size: 9rem; }
  `,
})
export class StockLocations {
  private readonly api = inject(ReceivingApi);
  private readonly catalogue = inject(CatalogueApi);
  private readonly preferences = inject(Preferences);
  protected readonly labels = this.preferences.labels;
  protected readonly configuration = inject(Configuration);
  protected readonly visibleNames = computed(() => nameFields.filter(field => this.configuration.show(field.key)));
  protected readonly locations = signal<StockLocation[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly cursors = signal<(string | undefined)[]>([undefined]);
  protected readonly loading = signal(false);
  protected readonly listError = signal<AdministrationError | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly notice = signal(false);
  protected readonly editing = signal<StockLocation | 'new' | null>(null);
  protected readonly form = new FormGroup({
    storage_location_name_english: new FormControl('', { nonNullable: true }),
    storage_location_name_sinhala: new FormControl('', { nonNullable: true }),
    storage_location_name_tamil: new FormControl('', { nonNullable: true }),
    status: new FormControl<'active' | 'inactive'>('active', { nonNullable: true }),
  });
  private readonly query = signal('');
  protected readonly searchInput = createSearchInput(value => {
    this.query.set(value);
    this.resetPaging();
  });
  private readonly refresh = signal(0);

  constructor() {
    effect(onCleanup => {
      const version = this.configuration.fields()?.revision;
      if (!version || !this.configuration.show('storage_location')) {
        this.locations.set([]);
        this.loading.set(false);
        this.searchInput.reset();
        this.query.set('');
        this.resetPaging();
        return;
      }
      const cursor = this.cursors().at(-1);
      const q = this.visibleNames().length ? this.query().trim() : '';
      this.refresh();
      this.loading.set(true);
      this.listError.set(null);
      let current = true;
      onCleanup(() => { current = false; });
      void this.api.stockLocations({ ...(q && { q }), ...(cursor && { cursor }) }).then(result => {
        if (!current) return;
        this.locations.set(result.items);
        this.next.set(result.next_cursor);
      }).catch((error: unknown) => {
        if (current) this.listError.set(administrationError(error));
      }).finally(() => {
        if (current) this.loading.set(false);
      });
    });
  }

  protected page(forward: boolean): void {
    const cursor = this.next();
    if (forward && cursor) this.cursors.update(history => [...history, cursor]);
    if (!forward && this.cursors().length > 1) this.cursors.update(history => history.slice(0, -1));
  }

  protected edit(item: StockLocation | 'new' | null): void {
    this.editing.set(item);
    this.notice.set(false);
    this.error.set(null);
    const location = item === 'new' ? null : item;
    this.form.reset({
      storage_location_name_english: location?.storage_location_name_english ?? '',
      storage_location_name_sinhala: location?.storage_location_name_sinhala ?? '',
      storage_location_name_tamil: location?.storage_location_name_tamil ?? '',
      status: location?.location_status ?? 'active',
    });
  }

  protected displayName(location: StockLocation): string {
    return this.catalogue.translated(stockLocationLabels(location)) || location.storage_location_name || '';
  }

  protected reload(): void { this.refresh.update(value => value + 1); }

  protected async save(): Promise<void> {
    const current = this.editing();
    if (this.busy() || !current || !this.configuration.show('storage_location')) return;
    const values = this.form.getRawValue();
    const names: Partial<Record<NameKey, string>> = {};
    for (const { key } of this.visibleNames()) {
      const name = values[key].trim();
      const previous = current === 'new' ? '' : current[key] ?? '';
      if (name !== previous) names[key] = name;
    }
    if (current === 'new' && !Object.values(names).some(Boolean)) {
      this.error.set({ code: 'invalid_field', field: 'storage_location', request_id: '' });
      return;
    }
    const statusChanged = current === 'new' || (!current.is_default && values.status !== current.location_status);
    const change = {
      ...names,
      ...(statusChanged && this.configuration.show('location_status') && { location_status: values.status }),
    };
    if (!Object.keys(change).length) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      if (current === 'new') {
        await this.api.createLocation(change);
      } else {
        await this.api.updateLocation(current.id, { revision: current.revision, ...change });
      }
      this.edit(null);
      this.notice.set(true);
      this.resetPaging();
      this.reload();
    } catch (error: unknown) {
      this.error.set(administrationError(error));
    } finally {
      this.busy.set(false);
    }
  }

  private resetPaging(): void {
    this.cursors.set([undefined]);
    this.next.set(null);
  }
}
