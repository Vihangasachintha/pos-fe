import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi, Choice, ChoiceKind } from './catalogue';
import { LoadingSkeleton } from './loading-skeleton';
import { Preferences } from './preferences';
import { createSearchInput } from './search-input';

@Component({
  selector: 'superpos-catalogue-choice',
  imports: [AdministrationFeedback, LoadingSkeleton],
  host: { '[class.compact-search]': 'compactSearch()' },
  styles: `
    :host(.compact-search) .catalogue-choice > label {
      margin-block-end: 0.3rem;
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--support);
    }
    :host(.compact-search) summary { min-block-size: 1.5rem; padding-block: 0.2rem; font-size: 0.8125rem; }
  `,
  template: `
    <div class="catalogue-choice">
      <label [for]="controlId()">{{ label() }}</label>
      <select [id]="controlId()" [value]="value()" [attr.aria-invalid]="invalid() || null"
        [attr.aria-describedby]="invalid() ? feedbackId() : null"
        [disabled]="disabled()" #select (change)="choose(select.value, searchPanel)">
        <option value="">{{ labels()[empty()] }}</option>
        @for (item of options(); track item.id) {
          <option [value]="item.id" [selected]="item.id === value()">{{ choiceLabel(item) }}</option>
        }
      </select>
      <details #searchPanel>
        <summary>{{ labels().searchChoices }}</summary>
        <label>
          <span>{{ labels().search }}</span>
          <input type="search" maxlength="120" [disabled]="disabled()" #searchBox [value]="searchInput.value()"
            (input)="searchInput.update(searchBox.value, $event)" (compositionstart)="searchInput.cancel()"
            (compositionend)="searchInput.update(searchBox.value)">
        </label>
        @if (error(); as failure) {
          <superpos-administration-feedback [error]="failure"/>
          <button class="secondary" type="button" (click)="retry()">{{ labels().retry }}</button>
        } @else if (loading()) {
          <superpos-loading-skeleton layout="list" [rows]="3"/>
        } @else {
          @if (items().length) {
            <ul class="choice-results">
              @for (item of items(); track item.id) {
                <li><button class="secondary" type="button" [disabled]="disabled()" (click)="choose(item.id, searchPanel, select)">{{ choiceLabel(item) }}</button></li>
              }
            </ul>
          } @else { <p>{{ labels().noChoices }}</p> }
          @if (next() || cursors().length > 1) {
            <div class="actions admin-actions">
              <button class="secondary" type="button" [disabled]="cursors().length === 1" (click)="navigate(false)">{{ labels().previousPage }}</button>
              <button class="secondary" type="button" [disabled]="!next()" (click)="navigate(true)">{{ labels().nextPage }}</button>
            </div>
          }
        }
      </details>
    </div>`,
})
export class CatalogueChoice {
  readonly kind = input.required<ChoiceKind>();
  readonly controlId = input.required<string>();
  readonly label = input.required<string>();
  readonly empty = input<'noneSelected' | 'allChoices' | 'defaultStockLocation'>('noneSelected');
  readonly value = input('');
  readonly currentLabel = input('');
  readonly excluded = input('');
  readonly disabled = input(false);
  readonly invalid = input(false);
  readonly compactSearch = input(false);
  readonly includeInactive = input(false);
  readonly feedbackId = input('product-feedback');
  readonly valueChange = output<string>();
  private readonly api = inject(CatalogueApi);
  private readonly configuration = inject(Configuration);
  private readonly prefs = inject(Preferences);
  protected readonly labels = this.prefs.labels;
  protected readonly items = signal<Choice[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly cursors = signal<(string | undefined)[]>([undefined]);
  protected readonly loading = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  private readonly query = signal('');
  protected readonly searchInput = createSearchInput(value => {
    this.query.set(value);
    this.cursors.set([undefined]);
  });
  private readonly refresh = signal(0);
  private readonly selected = signal<Choice | null>(null);
  protected readonly options = computed(() => {
    const choices = this.items();
    if (!this.value() || choices.some(item => item.id === this.value())) return choices;
    const selected = this.selected();
    const label = (selected?.id === this.value() ? this.choiceLabel(selected) : '') || this.currentLabel() || this.labels().unavailableValue;
    return [{ id: this.value(), label }, ...choices];
  });

  constructor() {
    effect(onCleanup => {
      if (!this.configuration.ready()) return;
      this.configuration.fields()?.revision;
      this.refresh();
      const kind = this.kind();
      const query = this.query().trim();
      const cursor = this.cursors().at(-1);
      const excluded = this.excluded();
      this.loading.set(true);
      this.error.set(null);
      let current = true;
      onCleanup(() => { current = false; });
      void this.api.choices(kind, query, cursor, this.includeInactive()).then(page => {
        if (!current) return;
        this.items.set(page.items.filter(item => item.id !== excluded && this.choiceLabel(item)));
        this.next.set(page.next);
      }).catch((error: unknown) => {
        if (current) { this.items.set([]); this.error.set(administrationError(error)); }
      }).finally(() => {
        if (current) this.loading.set(false);
      });
    });
  }

  protected choiceLabel(item: Choice): string {
    if ('label' in item) return item.label;
    return [this.api.translated(item.labels), item.sku].filter(Boolean).join(' · ');
  }

  protected choose(id: string, searchPanel: HTMLDetailsElement, select?: HTMLSelectElement): void {
    this.selected.set(this.items().find(item => item.id === id) ?? null);
    this.valueChange.emit(id);
    if (this.compactSearch() && searchPanel.open) {
      searchPanel.open = false;
      select?.focus();
    }
  }

  protected navigate(forward: boolean): void {
    const cursor = this.next();
    if (forward && cursor) this.cursors.update(values => [...values, cursor]);
    if (!forward && this.cursors().length > 1) this.cursors.update(values => values.slice(0, -1));
  }

  protected retry(): void { this.refresh.update(value => value + 1); }
}
