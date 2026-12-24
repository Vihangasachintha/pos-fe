import { Component, computed, effect, inject, signal } from '@angular/core';
import { Administration, administrationError, AdministrationError, Configuration, enabledLanguages, StoreLanguages } from './administration';
import { AdministrationFeedback } from './administration-feedback';
import { Language, languages, Preferences } from './preferences';

const enabledKey = { en: 'english_enabled', si: 'sinhala_enabled', ta: 'tamil_enabled' } as const;

@Component({
  selector: 'superpos-language-settings',
  imports: [AdministrationFeedback],
  template: `
    @if (draft(); as value) {
      <section class="panel admin-panel" aria-labelledby="store-languages-heading">
        <h2 id="store-languages-heading">{{ labels().storeLanguages }}</h2>
        <form (submit)="$event.preventDefault(); save()" [attr.aria-busy]="busy()">
          <fieldset class="language-options">
            <legend>{{ labels().enabledLanguages }}</legend>
            @for (language of languages; track language.value) {
              <label class="check-row" [attr.lang]="language.value">
                <input type="checkbox" #enabled [checked]="isEnabled(value, language.value)" [disabled]="busy()"
                  (change)="toggle(language.value, enabled.checked)">
                <span>{{ language.label }}</span>
              </label>
            }
          </fieldset>
          <label for="default-language">{{ labels().defaultLanguage }}</label>
          <select id="default-language" #select [disabled]="busy()" (change)="setDefault(select.value)">
            @for (language of languages; track language.value) {
              <option [value]="language.value" [lang]="language.value" [selected]="value.default_language === language.value">
                {{ language.label }}
              </option>
            }
          </select>
          @if (!valid()) { <p class="feedback error" role="status">{{ labels().defaultLanguageRule }}</p> }
          @if (savingSucceeded()) { <p class="feedback" role="status">{{ labels().saved }}</p> }
          <superpos-administration-feedback [error]="error()"/>
          @if (stale() || error()?.code === 'stale_revision') {
            @if (error()?.code !== 'stale_revision') { <p role="status">{{ labels().stale_revision }}</p> }
            @if (configuration.languages(); as latest) {
              <p class="hint">{{ labels().latest }} · {{ describe(latest) }}</p>
              <p class="hint">{{ labels().draft }} · {{ describe(value) }}</p>
            }
            <button class="secondary" type="button" (click)="useLatest(true)" [disabled]="busy()">{{ labels().keepDraft }}</button>
          }
          <div class="actions admin-actions">
            <button class="secondary" type="button" (click)="useLatest(false)" [disabled]="busy() || !dirty()">{{ labels().cancel }}</button>
            <button class="primary" type="submit" [disabled]="busy() || !dirty() || stale() || !valid()">
              {{ busy() ? labels().working : labels().save }}
            </button>
          </div>
        </form>
      </section>
    }
  `,
})
export class LanguageSettings {
  private readonly api = inject(Administration);
  protected readonly configuration = inject(Configuration);
  protected readonly labels = inject(Preferences).labels;
  protected readonly languages = languages;
  private readonly baseline = signal<StoreLanguages | null>(null);
  protected readonly draft = signal<StoreLanguages | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<AdministrationError | null>(null);
  protected readonly savingSucceeded = signal(false);
  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== JSON.stringify(this.baseline()));
  protected readonly stale = computed(() => this.dirty() && this.configuration.languages()?.revision !== this.baseline()?.revision);
  protected readonly valid = computed(() => {
    const draft = this.draft();
    return !!draft && this.isEnabled(draft, draft.default_language);
  });

  constructor() {
    effect(() => {
      const latest = this.configuration.languages();
      if (latest && !this.dirty()) this.replace(latest);
    });
  }

  private replace(value: StoreLanguages): void {
    this.baseline.set(value);
    this.draft.set(value);
  }

  protected isEnabled(value: StoreLanguages, language: Language): boolean {
    return value[enabledKey[language]];
  }

  protected describe(value: StoreLanguages): string {
    const enabled = enabledLanguages(value);
    const names = languages.filter(language => enabled.includes(language.value)).map(language => language.label);
    const fallback = languages.find(language => language.value === value.default_language)?.label;
    return names.join(', ') + ' · ' + this.labels().defaultLanguage + ' ' + fallback;
  }

  protected toggle(language: Language, enabled: boolean): void {
    const draft = this.draft();
    if (draft) this.draft.set({ ...draft, [enabledKey[language]]: enabled });
    this.savingSucceeded.set(false);
  }

  protected setDefault(language: string): void {
    const draft = this.draft();
    if (draft && languages.some(option => option.value === language)) {
      this.draft.set({ ...draft, default_language: language as Language });
    }
    this.savingSucceeded.set(false);
  }

  protected async useLatest(keep: boolean): Promise<void> {
    const saved = this.baseline();
    const draft = this.draft();
    this.busy.set(true);
    try {
      await this.configuration.refresh();
      if (this.configuration.error()) return;
      const latest = this.configuration.languages();
      if (!latest) return;
      this.replace(latest);
      if (keep && saved && draft) {
        const merged = { ...latest };
        for (const key of Object.values(enabledKey)) {
          if (draft[key] !== saved[key]) merged[key] = draft[key];
        }
        if (draft.default_language !== saved.default_language) merged.default_language = draft.default_language;
        this.draft.set(merged);
      }
      this.error.set(null);
      this.savingSucceeded.set(false);
    } finally {
      this.busy.set(false);
    }
  }

  protected async save(): Promise<void> {
    const draft = this.draft();
    if (!draft || !this.valid() || this.busy() || this.stale() || !this.dirty()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const saved = await this.api.saveLanguages(draft);
      this.replace(saved);
      this.configuration.changed(saved);
      this.savingSucceeded.set(true);
    } catch (error: unknown) {
      const details = administrationError(error);
      this.error.set(details);
      if (details.code === 'stale_revision') await this.configuration.refresh();
    } finally {
      this.busy.set(false);
    }
  }
}
