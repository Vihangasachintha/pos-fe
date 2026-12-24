import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { administrationError, AdministrationError, Configuration } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { CatalogueApi, Choice, ChoiceKind } from './catalogue';
import { Preferences } from './preferences';

@Component({
  selector: 'superpos-catalogue-choice',
  imports: [AdministrationFeedback],
  template: `
    <div class="catalogue-choice">
      <label [for]="controlId()">{{ label() }}</label>
      <select [id]="controlId()" [value]="value()" [attr.aria-invalid]="invalid() || null"
        [attr.aria-describedby]="invalid() ? 'product-feedback' : null"
        [disabled]="disabled()" #select (change)="choose(select.value)">
        <option value="">{{ labels()[empty()] }}</option>
        @for (item of options(); track item.id) {
          <option [value]="item.id" [selected]="item.id === value()">{{ choiceLabel(item) }}</option>
        }
      </select>
      <details>
        <summary>{{ labels().searchChoices }}</summary>
        <label>
          <span>{{ labels().search }}</span>
          <input type="search" maxlength="120" [disabled]="disabled()" #searchBox
            (input)="search(searchBox.value, $event)" (compositionend)="search(searchBox.value)">
        </label>
        @if (loading()) { <p role="status">{{ labels().checking }}</p> }
        @if (error(); as failure) {
          <superpos-administration-feedback [error]="failure"/>
          <button class="secondary" type="button" (click)="retry()">{{ labels().retry }}</button>
        } @else if (!loading()) {
          @if (items().length) {
            <ul class="choice-results">
              @for (item of items(); track item.id) {
                <li><button class="secondary" type="button" [disabled]="disabled()" (click)="choose(item.id)">{{ choiceLabel(item) }}</button></li>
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
  readonly empty = input<'noneSelected' | 'allChoices'>('noneSelected');
  readonly value = input('');
  readonly currentLabel = input('');
  readonly excluded = input('');
  readonly disabled = input(false);
  readonly invalid = input(false);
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
      const timer = setTimeout(async () => {
        try {
          const page = await this.api.choices(kind, query, cursor);
          if (!current) return;
          this.items.set(page.items.filter(item => item.id !== excluded && this.choiceLabel(item)));
          this.next.set(page.next);
        } catch (error: unknown) {
          if (current) { this.items.set([]); this.error.set(administrationError(error)); }
        } finally {
          if (current) this.loading.set(false);
        }
      }, 140);
      onCleanup(() => { current = false; clearTimeout(timer); });
    });
  }

  protected search(text: string, event?: Event): void {
    if (event instanceof InputEvent && event.isComposing) return;
    this.query.set(text);
    this.cursors.set([undefined]);
  }

  protected choiceLabel(item: Choice): string {
    return 'label' in item ? item.label : this.api.translated(item.labels);
  }

  protected choose(id: string): void {
    this.selected.set(this.items().find(item => item.id === id) ?? null);
    this.valueChange.emit(id);
  }

  protected navigate(forward: boolean): void {
    const cursor = this.next();
    if (forward && cursor) this.cursors.update(values => [...values, cursor]);
    if (!forward && this.cursors().length > 1) this.cursors.update(values => values.slice(0, -1));
  }

  protected retry(): void { this.refresh.update(value => value + 1); }
}
