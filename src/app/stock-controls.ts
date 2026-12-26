import { Component, computed, effect, inject, signal, untracked, viewChild, ElementRef } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { AdministrationError, administrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi, moneyDisplay, quantityDisplay } from './catalogue';
import { CatalogueChoice } from './catalogue-choice';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { createSearchInput } from './search-input';
import { StockAdjustment } from './stock-adjustment';
import {
  AdjustmentTarget, Movement, MovementPage, MovementQuery, OverviewDetails, OverviewItem, OverviewPage,
  OverviewQuery, StockControlsApi,
} from './stock-controls-api';

const overviewFields = {
  category_id: 'category', brand_id: 'brand', supplier_id: 'supplier', location_id: 'storage_location',
  stock_status: 'stock_status', expiry_status: 'expiry_status', warning_days: 'near_expiry_batches',
  expiry_from: 'expiry_date', expiry_to: 'expiry_date', updated_from: 'last_updated', updated_to: 'last_updated',
  received_from: 'received_at', received_to: 'received_at',
} as const satisfies Partial<Record<keyof OverviewQuery, string>>;
const movementFields = {
  location_id: 'storage_location', type: 'movement_type', from: 'movement_date_and_time',
  to: 'movement_date_and_time', reference: 'reference_number',
} as const satisfies Partial<Record<keyof MovementQuery, string>>;
const overviewChoices = [
  { key: 'category_id', kind: 'categories' }, { key: 'brand_id', kind: 'brands' },
  { key: 'supplier_id', kind: 'suppliers' }, { key: 'location_id', kind: 'stockLocations' },
] as const;
const overviewDates = [
  { from: 'received_from', to: 'received_to', field: 'received_at' },
  { from: 'expiry_from', to: 'expiry_to', field: 'expiry_date' },
  { from: 'updated_from', to: 'updated_to', field: 'last_updated' },
] as const;
const stockStates = ['in_stock', 'low', 'out', 'inactive'] as const;
const expiryStates = ['undated', 'near', 'future', 'expired'] as const;
const movementTypes = ['opening', 'receipt', 'adjustment', 'loss', 'sale', 'return'] as const;
const summaryFields = ['total_products', 'in_stock_products', 'low_stock_products', 'out_of_stock_products',
  'inactive_products', 'near_expiry_batches', 'expired_batches', 'total_inventory_value', 'total_retail_value',
  'damaged_stock_value'] as const;
const overviewColumns = ['product_image', 'product_name', 'sku', 'barcode', 'category', 'total_quantity', 'available_stock',
  'stock_status', 'unit_billing_price', 'unit_selling_price', 'minimum_stock_quantity', 'nearest_expiry_date', 'last_updated'] as const;
const movementColumns = ['movement_id', 'movement_date_and_time', 'movement_type', 'reference_number', 'product_name',
  'batch_number', 'storage_location', 'stock_condition', 'quantity_before', 'quantity_change', 'quantity_after',
  'unit_cost', 'reason', 'movement_notes', 'admin_id'] as const;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

@Component({
  imports: [RouterLink, AdministrationFeedback, CatalogueChoice, LoadingSkeleton, StockAdjustment],
  templateUrl: './stock-controls.html',
  styleUrl: './stock-controls.css',
})
export class StockControls {
  private readonly api = inject(StockControlsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly configuration = inject(Configuration);
  protected readonly prefs = inject(Preferences);
  protected readonly labels = this.prefs.labels;
  protected readonly catalogue = inject(CatalogueApi);
  protected readonly movementMode = this.route.snapshot.data['movements'] === true;
  private readonly linked = toSignal(this.route.queryParamMap);
  protected readonly overview = signal<OverviewPage | null>(null);
  protected readonly movements = signal<MovementPage | null>(null);
  protected readonly details = signal<OverviewDetails | null>(null);
  protected readonly selected = signal<string | null>(null);
  protected readonly adjustment = signal<AdjustmentTarget | null>(null);
  protected readonly postedID = signal('');
  protected readonly loading = signal(false);
  protected readonly detailLoading = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly detailError = signal<AdministrationError | null>(null);
  protected readonly filters = signal<OverviewQuery & MovementQuery>({});
  protected readonly cursors = signal<string[]>([]);
  protected readonly detailCursors = signal<string[]>([]);
  protected readonly next = computed(() => this.movementMode ? this.movements()?.next_cursor : this.overview()?.next_cursor);
  private readonly refresh = signal(0);
  private readonly detailRefresh = signal(0);
  private readonly filterKeys = this.movementMode ? movementFields : overviewFields;
  protected readonly overviewFields = overviewFields;
  protected readonly overviewChoices = overviewChoices;
  protected readonly overviewDates = overviewDates;
  protected readonly stockStates = stockStates;
  protected readonly expiryStates = expiryStates;
  protected readonly movementTypes = movementTypes;
  protected readonly summaryFields = summaryFields;
  protected readonly overviewColumns = computed(() => overviewColumns.filter(key => this.configuration.show(key)));
  protected readonly movementColumns = computed(() => movementColumns.filter(key => this.configuration.show(key)));
  protected readonly detailHeading = viewChild<ElementRef<HTMLElement>>('detailHeading');
  private adjustmentTrigger: HTMLElement | null = null;
  protected readonly searchInput = createSearchInput(value => this.setFilter('q', value.trim()));
  protected readonly hasSearch = computed(() => Object.values(this.filters()).some(value => value !== undefined && value !== ''));

  constructor() {
    effect(() => {
      const link = this.linked();
      if (!link || !this.movementMode) return;
      const initial: OverviewQuery & MovementQuery = {};
      for (const key of ['batch_id', 'product_id', 'movement_id'] as const) {
        const id = link.get(key);
        if (id && uuid.test(id)) initial[key] = id;
      }
      const reference = link.get('reference');
      if (reference && reference.length <= 120) initial.reference = reference;
      this.searchInput.reset();
      this.filters.set(initial);
      this.cursors.set([]);
    });
    effect(() => {
      const revision = this.configuration.fields()?.revision;
      if (!this.configuration.ready() || !revision) return;
      untracked(() => {
        const changed = { ...this.filters() };
        for (const key of Object.keys(this.filterKeys) as (keyof typeof changed)[]) {
          const field = (this.filterKeys as Partial<Record<keyof typeof changed, string>>)[key];
          if (field && !this.configuration.show(field)) delete changed[key];
        }
        this.filters.set(changed);
        this.cursors.set([]);
        this.detailCursors.set([]);
      });
    });
    effect(onCleanup => {
      if (!this.configuration.ready()) return;
      this.configuration.fields()?.revision;
      const filters = this.filters();
      const cursor = this.cursors().at(-1);
      this.refresh();
      this.loading.set(true);
      this.error.set(null);
      let active = true;
      onCleanup(() => { active = false; });
      const request = this.movementMode
        ? this.api.movements({ ...filters, cursor }).then(result => { if (active) this.movements.set(result); })
        : this.api.overview({ ...filters, cursor }).then(result => { if (active) this.overview.set(result); });
      void request.catch((error: unknown) => {
        if (active) this.error.set(administrationError(error));
      }).finally(() => {
        if (active) this.loading.set(false);
      });
    });
    effect(onCleanup => {
      const id = this.selected();
      if (!id || !this.configuration.ready()) return;
      const filters = this.filters();
      const cursor = this.detailCursors().at(-1);
      this.configuration.fields()?.revision;
      this.refresh();
      this.detailRefresh();
      this.detailLoading.set(true);
      this.detailError.set(null);
      let active = true;
      onCleanup(() => { active = false; });
      void this.api.details(id, { ...filters, cursor }).then(result => {
        if (active) this.details.set(result);
      }).catch((error: unknown) => {
        if (active) this.detailError.set(administrationError(error));
      }).finally(() => {
        if (active) this.detailLoading.set(false);
      });
    });
  }

  protected setFilter<K extends keyof (OverviewQuery & MovementQuery)>(key: K, value: string): void {
    this.filters.update(previous => ({ ...previous, [key]: value || undefined }));
    this.cursors.set([]);
    this.detailCursors.set([]);
    this.selected.set(null);
    this.details.set(null);
  }

  protected setWarning(value: string): void {
    this.filters.update(previous => ({ ...previous, warning_days: value ? Number(value) : undefined }));
    this.cursors.set([]);
    this.detailCursors.set([]);
  }

  protected clear(): void {
    this.searchInput.reset();
    this.filters.set({});
    this.cursors.set([]);
    this.selected.set(null);
    this.details.set(null);
    if (this.movementMode && this.linked()?.keys.length) {
      void this.router.navigate(['/inventory/movements'], { replaceUrl: true });
    }
  }

  protected showDetails(id: string): void {
    this.details.set(null);
    this.detailCursors.set([]);
    this.selected.set(id);
    requestAnimationFrame(() => this.detailHeading()?.nativeElement.focus());
  }

  protected page(forward: boolean, detail = false): void {
    const list = detail ? this.detailCursors : this.cursors;
    const cursor = detail ? this.details()?.next_cursor : this.next();
    if (forward && cursor) list.update(items => [...items, cursor]);
    if (!forward) list.update(items => items.slice(0, -1));
  }

  protected reload(detail = false): void {
    (detail ? this.detailRefresh : this.refresh).update(value => value + 1);
  }

  protected posted(id: string): void {
    this.postedID.set(id);
    this.reload();
  }

  protected openAdjustment(target: AdjustmentTarget, trigger: HTMLElement): void {
    this.adjustmentTrigger = trigger;
    this.adjustment.set(target);
  }

  protected closeAdjustment(): void {
    this.adjustment.set(null);
    const trigger = this.adjustmentTrigger;
    this.adjustmentTrigger = null;
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }

  protected canAdjust(): boolean {
    return ['reason', 'stock_condition', 'quantity_before', 'quantity_change', 'quantity_after']
      .every(key => this.configuration.show(key));
  }

  protected summaryLabel(key: typeof summaryFields[number]): string {
    return key === 'inactive_products' ? this.labels().inactiveProducts : this.configuration.label(key);
  }

  protected summaryValue(result: OverviewPage, key: typeof summaryFields[number]): string | number {
    const value = result.summary[key];
    return typeof value === 'string' ? moneyDisplay(value) : value ?? '—';
  }

  protected itemLabel(item: OverviewItem): string {
    return this.catalogue.translated(item.product_name) || item.sku || this.labels().stockDetails;
  }

  protected overviewValue(item: OverviewItem, key: Exclude<typeof overviewColumns[number], 'product_image'>): string {
    switch (key) {
      case 'product_name': return this.catalogue.translated(item.product_name) || '—';
      case 'category': return this.catalogue.translated(item.category) || '—';
      case 'stock_status': return this.term(item.stock_status);
      case 'unit_selling_price':
      case 'unit_billing_price': return moneyDisplay(item[key]);
      case 'total_quantity':
      case 'available_stock':
      case 'minimum_stock_quantity': return this.quantity(item[key], item.unit_of_measure);
      case 'last_updated': return item.last_updated ? this.prefs.formatTradeInstant(item.last_updated) : '—';
      default: return item[key] ?? '—';
    }
  }

  protected movementValue(item: Movement, key: typeof movementColumns[number]): string {
    switch (key) {
      case 'movement_id': return item.id;
      case 'product_name': return this.catalogue.translated(item.product_name) || item.sku || '—';
      case 'storage_location': return this.catalogue.translated(item.storage_location) || '—';
      case 'stock_condition':
      case 'movement_type': return this.term(item[key]);
      case 'movement_date_and_time': return item[key] ? this.prefs.formatTradeInstant(item[key]) : '—';
      case 'quantity_before':
      case 'quantity_after': return this.quantity(item[key], item.unit_of_measure);
      case 'quantity_change': return (item[key] && !item[key].startsWith('-') ? '+' : '') + this.quantity(item[key], item.unit_of_measure);
      case 'unit_cost': return moneyDisplay(item.unit_cost);
      case 'admin_id': return item.actor_name || item.admin_id || '—';
      case 'reason': return item.reason === 'customer_return' || item.reason === 'customer_return_inspected'
        ? this.term(item.reason) : item.reason ?? '—';
      default: return item[key] ?? '—';
    }
  }

  protected term(value?: string): string {
    const labels: Record<string, string> = this.labels();
    return value ? labels['stock_' + value] || labels[value] || value : '—';
  }

  protected quantity(value?: string, unit?: string): string {
    return value === undefined ? '—' : quantityDisplay(value) + (unit ? ' ' + this.term(unit) : '');
  }

  protected readonly money = moneyDisplay;
}
